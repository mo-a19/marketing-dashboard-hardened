/** The host name without its port. Understands IPv6, such as [::1]:3000. */
export function hostNameOf(hostHeader: string): string {
  const host = hostHeader.trim().toLowerCase();
  if (host.startsWith('[')) return host.slice(1, host.indexOf(']'));
  return host.split(':')[0];
}

/** Tailscale gives out 100.64.0.0 to 100.127.255.255. A name like 100.example.com is not one. */
function isTailscaleAddress(hostName: string): boolean {
  const match = /^100\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(hostName);
  if (!match) return false;
  const [second, third, fourth] = match.slice(1).map(Number);
  return second >= 64 && second <= 127 && third <= 255 && fourth <= 255;
}

export function isHostAllowed(hostHeader: string, setting = process.env.HERMES_HOST_LOCK): boolean {
  const mode = (setting || 'local').trim().toLowerCase();
  if (['off', 'disabled', 'false', '0'].includes(mode)) return true;

  const hostName = hostNameOf(hostHeader);
  if (mode === 'local') {
    return ['localhost', '127.0.0.1', '::1'].includes(hostName)
      || isTailscaleAddress(hostName)
      || hostName.endsWith('.ts.net');
  }
  return mode.split(',').map((v) => v.trim()).filter(Boolean).includes(hostName);
}
