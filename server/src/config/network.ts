import os from 'os';

export interface NetworkAddressInfo {
  interfaceName: string;
  address: string;
  url: string;
}

export function getLocalIPv4Addresses(port: number): NetworkAddressInfo[] {
  const interfaces = os.networkInterfaces();
  const results: NetworkAddressInfo[] = [];

  for (const [name, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        results.push({
          interfaceName: name,
          address: entry.address,
          url: `http://${entry.address}:${port}`,
        });
      }
    }
  }

  // Prioritize common Wi-Fi / LAN / Hotspot subnets ahead of virtual adapters
  results.sort((a, b) => {
    const score = (item: NetworkAddressInfo) => {
      const lower = item.interfaceName.toLowerCase();
      if (lower.includes('wi-fi') || lower.includes('wifi') || lower.includes('wlan')) return 0;
      if (item.address.startsWith('192.168.')) return 1;
      if (item.address.startsWith('10.')) return 2;
      if (lower.includes('ethernet')) return 3;
      if (lower.includes('vethernet') || lower.includes('virtual') || lower.includes('wsl') || lower.includes('docker')) return 9;
      return 5;
    };
    return score(a) - score(b);
  });

  return results;
}
