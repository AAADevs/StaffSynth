// Network connectivity check utility
// Helps diagnose why biometric devices might not be reachable

import * as dns from 'dns';
import * as net from 'net';

export interface NetworkCheckResult {
  isPrivateIP: boolean;
  canResolve: boolean;
  isReachable: boolean;
  error?: string;
  recommendations: string[];
}

/**
 * Check if an IP address is on a private network
 */
export function isPrivateIP(ip: string): boolean {
  return /^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)/.test(ip);
}

/**
 * Check network connectivity to a device
 */
export async function checkDeviceConnectivity(
  ip: string,
  port: number = 4370,
  timeout: number = 5000
): Promise<NetworkCheckResult> {
  const result: NetworkCheckResult = {
    isPrivateIP: isPrivateIP(ip),
    canResolve: false,
    isReachable: false,
    recommendations: [],
  };

  // Check if it's a private IP
  if (result.isPrivateIP) {
    result.recommendations.push(
      `Device IP ${ip} is on a private network.`,
      `If server is running in the cloud, it cannot access private IPs directly.`,
      `Solutions: 1) Run server on same network, 2) Use VPN, 3) Port forwarding, 4) Public IP`
    );
  }

  // Try to connect to the device
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let connected = false;

    const timer = setTimeout(() => {
      if (!connected) {
        socket.destroy();
        result.isReachable = false;
        result.error = `Connection timeout after ${timeout}ms`;
        result.recommendations.push(
          `Cannot reach device at ${ip}:${port}`,
          `Check: 1) Device is powered on, 2) IP address is correct, 3) Device is on same network, 4) Firewall allows port ${port}`
        );
        resolve(result);
      }
    }, timeout);

    socket.connect(port, ip, () => {
      connected = true;
      clearTimeout(timer);
      socket.destroy();
      result.isReachable = true;
      result.canResolve = true;
      result.recommendations.push(`✓ Successfully connected to ${ip}:${port}`);
      resolve(result);
    });

    socket.on('error', (err: any) => {
      if (!connected) {
        clearTimeout(timer);
        result.isReachable = false;
        result.error = err.message || 'Connection failed';
        
        if (err.code === 'ETIMEDOUT' || err.code === 'ECONNREFUSED') {
          result.recommendations.push(
            `Connection refused or timed out to ${ip}:${port}`,
            `Possible causes: Device is offline, wrong IP, firewall blocking, or network unreachable`
          );
        } else if (err.code === 'ENETUNREACH') {
          result.recommendations.push(
            `Network unreachable: ${ip}`,
            `Server cannot reach this network. Check network configuration.`
          );
        }
        
        resolve(result);
      }
    });
  });
}

/**
 * Get server's network information
 */
export function getServerNetworkInfo(): {
  isLocal: boolean;
  isCloud: boolean;
  recommendations: string[];
} {
  const os = require('os');
  const hostname = os.hostname();
  const isCloud = 
    hostname.includes('hostinger') ||
    hostname.includes('srv') ||
    process.env.VERCEL ||
    process.env.RAILWAY_ENVIRONMENT ||
    process.env.HEROKU_APP_NAME ||
    (process.env.MONGODB_URI && process.env.MONGODB_URI.includes('mongodb+srv://'));

  return {
    isLocal: !isCloud,
    isCloud: !!isCloud,
    recommendations: isCloud
      ? [
          'Server is running in cloud environment',
          'Cannot directly access devices on private networks',
          'Consider: VPN tunnel, local server deployment, or device with public IP'
        ]
      : [
          'Server appears to be running locally',
          'Should be able to access devices on same network',
          'If connection fails, check: network configuration, firewall, device IP'
        ]
  };
}

