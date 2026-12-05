const { createPublicKey } = require('node:crypto');
const { readFileSync } = require('node:fs');
const product = require('../../package.json');
const trust = require('../release/update-trust.json');

function ed25519(key) {
  if (typeof key !== 'string' ||
      createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }).asymmetricKeyType !== 'ed25519') {
    throw new Error('Set the reviewed Ed25519 public key in app/release/update-trust.json.');
  }
  return key;
}

function desktopBuildConfig() {
  const kind = process.env.SCIMATE_DESKTOP_KIND || 'local';
  const preview = process.env.SCIMATE_DESKTOP_PREVIEW === '1';
  if (kind === 'release') {
    if (preview || process.env.SCIMATE_DESKTOP_FIXTURE) throw new Error('Release builds cannot use a desktop fixture or preview.');
    return { kind, version: product.version, publicKey: ed25519(trust.publicKey), registry: '', preview };
  }
  if (kind === 'fixture') {
    if (preview) throw new Error('The fixture uses its own app identity.');
    const fixture = JSON.parse(readFileSync(process.env.SCIMATE_DESKTOP_FIXTURE, 'utf8'));
    const registry = new URL(fixture.registry);
    if (!['127.0.0.1', 'localhost'].includes(registry.hostname) || registry.protocol !== 'http:' ||
        registry.username || registry.password || registry.pathname !== '/' || registry.search || registry.hash ||
        !/^0\.1\.(0|[1-9][0-9]{0,3})$/.test(fixture.version)) {
      throw new Error('Fixture builds require a loopback registry and a 0.1.x version.');
    }
    return { kind, version: fixture.version, publicKey: ed25519(fixture.publicKey), registry: registry.href, preview };
  }
  if (kind !== 'local' || process.env.SCIMATE_DESKTOP_FIXTURE) throw new Error('Invalid SciMate desktop build kind.');
  return { kind, version: product.version, publicKey: '', registry: '', preview };
}

module.exports = { desktopBuildConfig };
