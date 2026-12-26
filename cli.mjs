#!/usr/bin/env node
import { checkPackage, POLICIES } from './src/check.js';

const args = process.argv.slice(2);
const input = args.find((arg) => !arg.startsWith('--'));
if (!input) {
  console.error('Usage: node cli.mjs <package ID or type> [--json]');
  process.exit(2);
}
try {
  const report = await checkPackage(input);
  if (args.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(report.headline);
    console.log(`Version checked: ${report.version} (latest: ${report.latest.version} at ${report.latest.address})`);
    if (report.policy !== null) console.log(`Policy: ${POLICIES[report.policy] ?? `unknown (${report.policy})`}`);
    if (report.holder) console.log(`Held by: ${report.holder.address}${report.holder.type ? ` (${report.holder.type})` : ''}`);
    if (report.capId) console.log(`UpgradeCap: ${report.capId}, last changed ${report.lastCapChange}`);
  }
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
