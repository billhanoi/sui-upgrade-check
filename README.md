# sui-upgrade-check

Who can still change this Sui package? Paste a package ID, get the answer from mainnet.

A Sui package is upgraded with an object called `UpgradeCap`. Whoever controls it can publish new code under the same package. This tool finds that object and reports where it is now.

**Try it:** https://billhanoi.github.io/sui-upgrade-check/ (no wallet, no sign-up)

## Command line

Node 20 or newer, nothing to install:

```
node cli.mjs 0x2c8d603bc51326b8c13cef9dd07031a408a48dddb541963357661df5d3204809
node cli.mjs 0xdba34672e30cb065b1f93e3ab55318768fd6fef66c15942c9f7cb846e2f900e7::usdc::USDC --json
```

## What the answers mean

| Status | Meaning |
| --- | --- |
| `address` | One address holds the cap and can upgrade |
| `object` | Another object holds the cap. Its contract may add rules such as votes or delays |
| `wrapped` | The cap is stored inside another object. Upgrades may be possible; the tool cannot see the rules |
| `open` | The cap is a shared object, so anyone can use it |
| `immutable` | The cap was destroyed or frozen, so nobody can upgrade |
| `system` | Sui framework package, changed only by protocol upgrades |
| `unknown` | The publish transaction does not show the cap |

## How it works

1. Find version 1 of the package and the transaction that published it.
2. Find the `UpgradeCap` created there whose `package` field matches.
3. Read who owns the cap now.
4. If the cap is no longer visible, read the last transaction that touched it. A deleted cap means the package is immutable. A cap that was not deleted was wrapped. The two look the same if you only query the object.

## Limits

- An address does not reveal whether it is one person or a multisig, so the tool does not guess.
- It does not read the rules of a contract that holds the cap.
- It checks the package you paste, not the packages it depends on.
- "Immutable" does not mean safe. It only means the code will not change.

## Tests

```
node --test
```

The tests use a fake GraphQL endpoint and need no network.

Built with AI coding assistance. MIT license.
