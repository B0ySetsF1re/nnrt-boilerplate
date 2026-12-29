// The release action has written the new version to the root package.json. This gives it to every
// workspace too, and to package-lock.json, before the action commits. CommonJS, because the action
// loads it with require().
const { globSync, readFileSync, writeFileSync } = require('node:fs');

const edit = (file, change) => {
  const content = JSON.parse(readFileSync(file, 'utf8'));
  change(content);
  writeFileSync(file, `${JSON.stringify(content, null, 2)}\n`);
};

exports.preCommit = ({ version }) => {
  const { workspaces } = JSON.parse(readFileSync('package.json', 'utf8'));
  const files = globSync(workspaces.map((folder) => `${folder}/package.json`));
  for (const file of files) edit(file, (content) => (content.version = version));

  edit('package-lock.json', (lock) => {
    lock.version = version;
    for (const [path, entry] of Object.entries(lock.packages)) {
      // The rest are installed packages, with versions of their own.
      if (!path.includes('node_modules')) entry.version = version;
    }
  });
};
