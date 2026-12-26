import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPackage, parsePackageId } from '../src/check.js';

const pad = (hex) => `0x${hex.padStart(64, '0')}`;
const PKG = pad('abc');
const CAP = pad('ca9');
const CAP_TYPE = `${pad('2')}::package::UpgradeCap`;

const capNode = (address, pkg) => ({
  address,
  outputState: { asMoveObject: { contents: { type: { repr: CAP_TYPE }, json: { package: pkg, policy: 0 } } } },
});
const page = (nodes, endCursor = null) => ({
  transaction: { effects: { objectChanges: { pageInfo: { hasNextPage: endCursor !== null, endCursor }, nodes } } },
});

// A small stand-in for the GraphQL endpoint, answering by the shape of the query.
function fakeChain({ owner, policy = 0, publish, deleted = false, holderType = null }) {
  const publishPages = publish ?? [page([capNode(CAP, PKG)])];
  return async (_url, { body }) => {
    const { query, variables } = JSON.parse(body);
    let data;
    if (query.includes('packageAt')) {
      data = {
        package: {
          address: PKG,
          version: 1,
          packageAt: { address: PKG, previousTransaction: { digest: 'publish', effects: { timestamp: 'T0' } } },
          packageVersionsAfter: { nodes: [{ address: pad('def'), version: 4 }] },
        },
      };
    } else if (variables.digest === 'publish') {
      data = publishPages[Number(variables.after ?? 0)];
    } else if (variables.digest === 'last') {
      data = page([{ address: CAP, idDeleted: deleted }]);
    } else if (variables.id === CAP) {
      data = {
        object: owner ? { owner, asMoveObject: { contents: { json: { policy } } } } : null,
        transactions: { nodes: [{ digest: 'last', effects: { timestamp: 'T1' } }] },
      };
    } else {
      data = { object: holderType ? { asMoveObject: { contents: { type: { repr: holderType } } } } : null };
    }
    return { status: 200, json: async () => ({ data }) };
  };
}
const run = (chain) => checkPackage(PKG, { fetchFn: fakeChain(chain) });
const heldBy = (hex) => ({ __typename: 'AddressOwner', address: { address: pad(hex) } });

test('accepts package IDs and full types, rejects anything else', () => {
  assert.equal(parsePackageId(' 0xABC '), PKG);
  assert.equal(parsePackageId('0xabc::coin::COIN'), PKG);
  for (const bad of ['', 'abc', '0x', '0xzz', `0x${'1'.repeat(65)}`, undefined]) {
    assert.throws(() => parsePackageId(bad));
  }
});

test('reports the address that holds the cap, the policy and the latest version', async () => {
  const report = await run({ owner: heldBy('f00'), policy: 128 });
  assert.equal(report.status, 'address');
  assert.equal(report.holder.address, pad('f00'));
  assert.equal(report.policy, 128);
  assert.deepEqual(report.latest, { address: pad('def'), version: 4 });
});

test('tells an object holder apart from a plain address', async () => {
  const report = await run({ owner: heldBy('f00'), holderType: '0x9::vault::Vault' });
  assert.equal(report.status, 'object');
  assert.equal(report.holder.type, '0x9::vault::Vault');
});

test('a deleted cap means immutable, a wrapped cap does not', async () => {
  assert.equal((await run({ owner: null, deleted: true })).status, 'immutable');
  assert.equal((await run({ owner: null, deleted: false })).status, 'wrapped');
});

test('a shared cap is open to anyone, a frozen cap to nobody', async () => {
  assert.equal((await run({ owner: { __typename: 'Shared' } })).status, 'open');
  assert.equal((await run({ owner: { __typename: 'Immutable' } })).status, 'immutable');
});

test('finds the cap on a later page and ignores caps of other packages', async () => {
  const publish = [page([capNode(pad('bad'), pad('999'))], 1), page([capNode(CAP, PKG)])];
  assert.equal((await run({ owner: heldBy('f00'), publish })).capId, CAP);
});

test('says unknown when the publish transaction has no matching cap', async () => {
  assert.equal((await run({ publish: [page([])] })).status, 'unknown');
});

test('surfaces GraphQL errors instead of guessing', async () => {
  const fetchFn = async () => ({ status: 200, json: async () => ({ errors: [{ message: 'boom' }] }) });
  await assert.rejects(checkPackage(PKG, { fetchFn }), /boom/);
});
