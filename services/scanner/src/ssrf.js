'use strict';

const dns = require('dns').promises;
const net = require('net');

function isPrivateIPv4(ip) {
  const [a, b] = ip.split('.').map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;            // link-local, incl. instance metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;  // CGNAT
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;                          // multicast / reserved
  return false;
}

function isPrivateIPv6(ip) {
  const s = ip.toLowerCase();
  if (s === '::1' || s === '::') return true;
  if (s.startsWith('fe80') || s.startsWith('fec0')) return true;
  if (s.startsWith('fc') || s.startsWith('fd')) return true;
  const mapped = s.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  return false;
}

function isPrivateIP(ip) {
  return net.isIPv4(ip) ? isPrivateIPv4(ip) : isPrivateIPv6(ip);
}

class BlockedTargetError extends Error {
  constructor(message) { super(message); this.name = 'BlockedTargetError'; }
}

async function assertPublicHost(hostname) {
  if (!hostname || hostname.toLowerCase() === 'localhost') {
    throw new BlockedTargetError('Target host is not permitted.');
  }
  let addresses;
  if (net.isIP(hostname)) {
    addresses = [{ address: hostname }];
  } else {
    try {
      addresses = await dns.lookup(hostname, { all: true });
    } catch {
      throw new BlockedTargetError('Target hostname could not be resolved.');
    }
  }
  for (const { address } of addresses) {
    if (isPrivateIP(address)) {
      throw new BlockedTargetError('Target resolves to a non-public address and was rejected.');
    }
  }
}

module.exports = { assertPublicHost, isPrivateIP, BlockedTargetError };
