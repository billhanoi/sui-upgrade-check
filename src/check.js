// Who can change this Sui package? Read-only, GraphQL only, no dependencies.
export const DEFAULT_ENDPOINT = 'https://graphql.mainnet.sui.io/graphql';

const CAP_TYPE = `0x${'2'.padStart(64, '0')}::package::UpgradeCap`;
const SYSTEM_PACKAGES = new Set(['1', '2', '3', 'dee9'].map((id) => `0x${id.padStart(64, '0')}`));

export const POLICIES = {
  0: 'Compatible: function bodies can be rewritten, public signatures must stay',
  128: 'Additive: new code can be added, existing code cannot change',
  192: 'Dependency-only: only the packages it depends on can change',
};

const PACKAGE_QUERY = `query($id: SuiAddress!) {
  package(address: $id) {
    address
    version
    packageAt(version: 1) {
      address
      previousTransaction { digest effects { timestamp } }
    }
    packageVersionsAfter(last: 1) { nodes { address version } }
  }
}`;

const PUBLISH_QUERY = `query($digest: String!, $after: String) {
  transaction(digest: $digest) {
    effects {
      objectChanges(first: 50, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { address outputState { asMoveObject { contents { type { repr } json } } } }
      }
    }
  }
}`;

const CAP_QUERY = `query($id: SuiAddress!) {
  object(address: $id) {
    asMoveObject { contents { json } }
    owner {
      __typename
      ... on AddressOwner { address { address } }
      ... on ObjectOwner { address { address } }
      ... on ConsensusAddressOwner { address { address } }
    }
  }
  transactions(last: 1, filter: { affectedObject: $id }) {
    nodes { digest effects { timestamp } }
  }
}`;

const LAST_CHANGE_QUERY = `query($digest: String!, $after: String) {
  transaction(digest: $digest) {
    effects {
      objectChanges(first: 50, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { address idDeleted }
      }
    }
  }
}`;

const HOLDER_QUERY = `query($id: SuiAddress!) {
  object(address: $id) { address asMoveObject { contents { type { repr } } } }
}`;

// Accepts a package ID or a full type such as 0x2::sui::SUI.
export function parsePackageId(text) {
  const match = /^\s*0x([0-9a-f]{1,64})(::\w+(::\w+)?(<.*>)?)?\s*$/i.exec(text ?? '');
  if (!match) throw new Error('Paste a package ID (0x…) or a full type such as 0x…::module::Type');
  return `0x${match[1].toLowerCase().padStart(64, '0')}`;
}

export function createClient({ endpoint = DEFAULT_ENDPOINT, fetchFn = fetch } = {}) {
  return async function query(text, variables) {
    const response = await fetchFn(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: text, variables }),
      signal: AbortSignal.timeout(25000),
    });
    const reply = await response.json().catch(() => ({}));
    if (reply.errors?.length) throw new Error(`Sui GraphQL error: ${reply.errors[0].message}`);
    if (!reply.data) throw new Error(`Sui GraphQL error: HTTP ${response.status}`);
    return reply.data;
  };
}

// Walk every page of a transaction's object changes until one matches.
async function findChange(query, text, digest, matches) {
  for (let after = null; ; ) {
    const { transaction } = await query(text, { digest, after });
    const changes = transaction?.effects?.objectChanges;
    if (!changes) return null;
    const found = changes.nodes.find(matches);
    if (found) return found;
    if (!changes.pageInfo.hasNextPage) return null;
    after = changes.pageInfo.endCursor;
  }
}

export async function checkPackage(input, options = {}) {
  const query = createClient(options);
  const id = parsePackageId(input);
  const { package: pkg } = await query(PACKAGE_QUERY, { id });
  if (!pkg) throw new Error('No package with this ID on Sui mainnet');

  const latest = pkg.packageVersionsAfter?.nodes?.[0] ?? pkg;
  const first = pkg.packageAt;
  const report = {
    id,
    version: Number(pkg.version),
    latest: { address: latest.address, version: Number(latest.version) },
    publishedAt: first?.previousTransaction?.effects?.timestamp ?? null,
    capId: null,
    policy: null,
    holder: null,
    lastCapChange: null,
  };

  if (SYSTEM_PACKAGES.has(id)) {
    return { ...report, status: 'system', headline: 'System package: it changes only through a Sui protocol upgrade' };
  }

  const digest = first?.previousTransaction?.digest;
  const cap =
    digest &&
    (await findChange(query, PUBLISH_QUERY, digest, (node) => {
      const contents = node.outputState?.asMoveObject?.contents;
      return contents?.type?.repr === CAP_TYPE && contents.json?.package === first.address;
    }));
  if (!cap) {
    return {
      ...report,
      status: 'unknown',
      headline: 'Unknown: the publish transaction does not show where the upgrade permission went',
    };
  }

  report.capId = cap.address;
  const { object, transactions } = await query(CAP_QUERY, { id: cap.address });
  const last = transactions?.nodes?.[0];
  report.lastCapChange = last?.effects?.timestamp ?? null;

  if (!object) {
    // The cap is gone from view: either destroyed for good, or stored inside another object.
    const change =
      last && (await findChange(query, LAST_CHANGE_QUERY, last.digest, (node) => node.address === cap.address));
    if (change?.idDeleted) {
      return { ...report, status: 'immutable', headline: 'Nobody can upgrade it: the upgrade permission was destroyed' };
    }
    return {
      ...report,
      status: 'wrapped',
      headline: 'Possibly upgradeable: the permission sits inside another object, so its contract sets the rules',
    };
  }

  report.policy = Number(object.asMoveObject.contents.json.policy);
  return { ...report, ...(await describeOwner(query, object.owner)) };
}

async function describeOwner(query, owner) {
  const address = owner.address?.address ?? null;
  switch (owner.__typename) {
    case 'Immutable':
      return { status: 'immutable', headline: 'Nobody can upgrade it: the upgrade permission is frozen' };
    case 'Shared':
      return { status: 'open', headline: 'Anyone can upgrade it: the upgrade permission is a shared object' };
    case 'ObjectOwner':
      return {
        status: 'object',
        headline: 'Upgradeable: the permission is held by another object',
        holder: { address, type: null },
      };
    case 'AddressOwner':
    case 'ConsensusAddressOwner': {
      // An address can also be the ID of an object that received the cap.
      const { object } = await query(HOLDER_QUERY, { id: address });
      const type = object?.asMoveObject?.contents?.type?.repr ?? null;
      return type
        ? { status: 'object', headline: 'Upgradeable: the permission was sent to another object', holder: { address, type } }
        : { status: 'address', headline: 'Upgradeable: one address holds the permission', holder: { address, type: null } };
    }
    default:
      return { status: 'unknown', headline: `Unknown owner kind: ${owner.__typename}` };
  }
}
