// One-shot GitHub publisher using GitHub's device authorization flow.
//
// Run: node scripts/github-publish.mjs
// If authorization was already granted, resume with:
//   node scripts/github-publish.mjs --resume
//
// It prints a one-time code, waits for you to approve it at
// https://github.com/login/device, then creates the repository and uploads
// every source file with the GitHub REST API. No git/gh CLI is required.
//
// The OAuth token is saved to .github-token.json (git-ignored) and is never
// printed to the console. Revoke it later at:
// https://github.com/settings/connections/applications/178c6fc778ccc68e1d6a

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const CLIENT_ID = '178c6fc778ccc68e1d6a'; // GitHub CLI's public OAuth client id
const REPO_NAME = 'wisdom-wealth-connect';
const REPO_DESC = 'Wisdom Wealth Connect - ICSE/ISC school management system';
const TOKEN_FILE = path.join(ROOT, '.github-token.json');

const EXCLUDE_DIRS = new Set([
  'node_modules', '.toolchain', 'dist', '.data', 'uploads', '.uploads',
  'coverage', '.git',
]);
const EXCLUDE_FILES = new Set(['.env', '.env.local', '.github-token.json']);
const EXCLUDE_SUFFIX = ['.log'];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function api(url, token, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'wisdom-wealth-connect-publisher',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  const text = await response.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: response.status, ok: response.ok, body };
}

function listFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!EXCLUDE_DIRS.has(entry.name)) listFiles(full, out);
    } else if (entry.isFile()) {
      if (EXCLUDE_FILES.has(entry.name)) continue;
      if (EXCLUDE_SUFFIX.some((suffix) => entry.name.endsWith(suffix))) continue;
      out.push({ full, rel: path.relative(ROOT, full).split(path.sep).join('/') });
    }
  }
  return out;
}

async function authorize() {
  const deviceResponse = await fetch('https://github.com/login/device/code', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': 'wisdom-wealth-connect-publisher',
    },
    body: new URLSearchParams({ client_id: CLIENT_ID, scope: 'repo read:user workflow' }),
  });
  const device = await deviceResponse.json();
  if (device.error || !device.user_code) {
    throw new Error(`Device code request failed: ${JSON.stringify(device)}`);
  }

  console.log('\n============================================================');
  console.log('  YOUR ONE-TIME GITHUB CODE:', device.user_code);
  console.log('  Open https://github.com/login/device');
  console.log('  (in the Chrome where you are already signed in)');
  console.log('  Enter that code and click Authorize.');
  console.log('============================================================\n');

  let interval = Number(device.interval) || 5;
  const deadline = Date.now() + (Number(device.expires_in) - 10) * 1000;
  while (Date.now() < deadline) {
    await sleep(interval * 1000);
    const response = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'wisdom-wealth-connect-publisher',
      },
      body: new URLSearchParams({
        client_id: CLIENT_ID,
        device_code: device.device_code,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      }),
    });
    const result = await response.json();
    if (result.access_token) {
      fs.writeFileSync(
        TOKEN_FILE,
        JSON.stringify({ token: result.access_token, obtainedAt: new Date().toISOString() }, null, 2),
        { mode: 0o600 },
      );
      return result.access_token;
    }
    if (result.error === 'slow_down') {
      interval += 5;
      continue;
    }
    if (result.error === 'expired_token') throw new Error('The code expired. Run the script again.');
    if (result.error === 'access_denied') throw new Error('Authorization was declined.');
    if (result.error && result.error !== 'authorization_pending') {
      throw new Error(`Token polling failed: ${JSON.stringify(result)}`);
    }
  }
  throw new Error('Authorization timed out. Run the script again.');
}

async function main() {
  const resume = process.argv.includes('--resume');
  let token;
  if (resume) {
    if (!fs.existsSync(TOKEN_FILE)) throw new Error('No saved authorization. Run without --resume.');
    token = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8')).token;
    console.log('Using the authorization you already approved.');
  } else {
    token = await authorize();
  }

  // Identify the account and record its login in the local token file.
  const me = await api('https://api.github.com/user', token);
  if (!me.ok) throw new Error(`Could not read GitHub user: ${JSON.stringify(me.body)}`);
  const owner = me.body.login;
  const saved = fs.existsSync(TOKEN_FILE)
    ? JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'))
    : {};
  fs.writeFileSync(
    TOKEN_FILE,
    JSON.stringify({ ...saved, token, owner, obtainedAt: saved.obtainedAt || new Date().toISOString() }, null, 2),
    { mode: 0o600 },
  );
  console.log(`Connected as GitHub user: ${owner}`);

  // Create the repository, or reuse it if a previous run already created it.
  let repo = await api('https://api.github.com/user/repos', token, {
    method: 'POST',
    body: JSON.stringify({
      name: REPO_NAME,
      description: REPO_DESC,
      private: false,
      auto_init: false,
    }),
  });
  if (repo.status === 422) {
    const existing = await api(`https://api.github.com/repos/${owner}/${REPO_NAME}`, token);
    if (!existing.ok) throw new Error(`Repository is unavailable: ${JSON.stringify(existing.body)}`);
    repo = existing;
    console.log(`Using existing repository: ${owner}/${REPO_NAME}`);
  } else if (!repo.ok) {
    throw new Error(`Could not create repository: ${JSON.stringify(repo.body)}`);
  } else {
    console.log(`Created repository: ${owner}/${REPO_NAME}`);
  }

  const branch = repo.body.default_branch || 'main';
  const refUrl = `https://api.github.com/repos/${owner}/${REPO_NAME}/git/ref/heads/${branch}`;
  let ref = await api(refUrl, token);

  // GitHub rejects blob writes to a repository with no commits yet.
  // Create one tiny initial commit through the Contents API first.
  if (!ref.ok) {
    const init = await api(`https://api.github.com/repos/${owner}/${REPO_NAME}/contents/.gitkeep`, token, {
      method: 'PUT',
      body: JSON.stringify({
        message: 'Initialize repository',
        content: Buffer.from('').toString('base64'),
        branch,
      }),
    });
    if (!init.ok) throw new Error(`Initial commit failed: ${JSON.stringify(init.body)}`);
    ref = await api(refUrl, token);
    console.log('Initialized empty repository with a first commit.');
  }
  const parent = ref.ok ? ref.body.object.sha : null;

  // Upload every source file as a Git blob.
  const files = listFiles(ROOT);
  console.log(`Uploading ${files.length} files...`);
  const treeEntries = [];
  for (const { full, rel } of files) {
    const content = fs.readFileSync(full).toString('base64');
    const blob = await api(`https://api.github.com/repos/${owner}/${REPO_NAME}/git/blobs`, token, {
      method: 'POST',
      body: JSON.stringify({ content, encoding: 'base64' }),
    });
    if (!blob.ok) throw new Error(`Blob upload failed for ${rel}: ${JSON.stringify(blob.body)}`);
    treeEntries.push({ path: rel, mode: '100644', type: 'blob', sha: blob.body.sha });
  }

  // Build a tree, commit it, and point the branch at it.
  const tree = await api(`https://api.github.com/repos/${owner}/${REPO_NAME}/git/trees`, token, {
    method: 'POST',
    body: JSON.stringify({ base_tree: parent || undefined, tree: treeEntries }),
  });
  if (!tree.ok) throw new Error(`Tree creation failed: ${JSON.stringify(tree.body)}`);

  const commit = await api(`https://api.github.com/repos/${owner}/${REPO_NAME}/git/commits`, token, {
    method: 'POST',
    body: JSON.stringify({
      message: 'Initial import of Wisdom Wealth Connect',
      tree: tree.body.sha,
      parents: parent ? [parent] : [],
    }),
  });
  if (!commit.ok) throw new Error(`Commit creation failed: ${JSON.stringify(commit.body)}`);

  const updated = await api(`https://api.github.com/repos/${owner}/${REPO_NAME}/git/refs/heads/${branch}`, token, {
    method: 'PATCH',
    body: JSON.stringify({ sha: commit.body.sha, force: false }),
  });
  if (!updated.ok) throw new Error(`Ref update failed: ${JSON.stringify(updated.body)}`);

  console.log('\nDone.');
  console.log(`Repository: https://github.com/${owner}/${REPO_NAME}`);
  console.log('Next: in Vercel, Add New -> Project -> Import this repository.');
  console.log('Token saved locally to .github-token.json (git-ignored).');
}

main().catch((error) => {
  console.error('\nFAILED:', error.message);
  process.exitCode = 1;
});
