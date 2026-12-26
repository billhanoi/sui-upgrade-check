import { checkPackage, POLICIES } from './src/check.js';

const form = document.querySelector('#form');
const input = document.querySelector('#package');
const result = document.querySelector('#result');
const submit = form.querySelector('button');

function show(message, className) {
  const line = document.createElement('p');
  line.textContent = message;
  line.className = className;
  result.replaceChildren(line);
}

function render(report) {
  show(report.headline, `headline ${report.status}`);
  const rows = [
    ['Version checked', `${report.version} of ${report.latest.version}`],
    ['Latest version at', report.latest.version > report.version && report.latest.address],
    ['Allowed changes', report.policy !== null && (POLICIES[report.policy] ?? `Unknown policy ${report.policy}`)],
    ['Held by', report.holder?.address],
    ['Holder type', report.holder?.type],
    ['UpgradeCap', report.capId],
    ['Cap last changed', report.lastCapChange?.slice(0, 10)],
    ['First published', report.publishedAt?.slice(0, 10)],
  ];
  const list = document.createElement('dl');
  for (const [name, value] of rows) {
    if (!value) continue;
    const term = document.createElement('dt');
    const detail = document.createElement('dd');
    term.textContent = name;
    detail.textContent = value;
    list.append(term, detail);
  }
  result.append(list);
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  submit.disabled = true;
  show('Reading the chain…', 'muted');
  try {
    render(await checkPackage(input.value));
  } catch (error) {
    show(error.message, 'error');
  }
  submit.disabled = false;
});

for (const button of document.querySelectorAll('[data-id]')) {
  button.addEventListener('click', () => {
    input.value = button.dataset.id;
    form.requestSubmit();
  });
}
