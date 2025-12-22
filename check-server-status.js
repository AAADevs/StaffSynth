#!/usr/bin/env node

/**
 * Server Status Diagnostic Script
 * Checks if the server is running and API endpoints are accessible
 */

import http from 'http';
import https from 'https';

const PORT = process.env.PORT || 3000;
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;

console.log('🔍 Server Status Diagnostic Tool\n');
console.log(`Checking server at: ${BASE_URL}\n`);

// Test function
function testEndpoint(path, method = 'GET') {
  return new Promise((resolve) => {
    const url = new URL(path, BASE_URL);
    const protocol = url.protocol === 'https:' ? https : http;
    
    const options = {
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
      method: method,
      timeout: 5000,
      headers: {
        'User-Agent': 'Server-Status-Checker/1.0'
      }
    };

    const req = protocol.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        resolve({
          success: true,
          status: res.statusCode,
          statusText: res.statusMessage,
          headers: res.headers,
          body: data.substring(0, 200) // First 200 chars
        });
      });
    });

    req.on('error', (error) => {
      resolve({
        success: false,
        error: error.message,
        code: error.code
      });
    });

    req.on('timeout', () => {
      req.destroy();
      resolve({
        success: false,
        error: 'Request timeout',
        code: 'ETIMEDOUT'
      });
    });

    req.end();
  });
}

async function runDiagnostics() {
  const results = {
    serverReachable: false,
    endpoints: {}
  };

  // Test 1: Basic server connectivity
  console.log('1️⃣ Testing basic server connectivity...');
  const basicTest = await testEndpoint('/');
  if (basicTest.success) {
    console.log(`   ✅ Server is reachable (Status: ${basicTest.status})`);
    results.serverReachable = true;
  } else {
    console.log(`   ❌ Server is NOT reachable`);
    console.log(`   Error: ${basicTest.error} (Code: ${basicTest.code})`);
    console.log('\n   💡 Possible causes:');
    console.log('      - Server is not running (run: npm run dev)');
    console.log('      - Wrong port (check PORT environment variable)');
    console.log('      - Firewall blocking connection');
    console.log('      - Server crashed (check logs)');
    return results;
  }

  // Test 2: API endpoints
  console.log('\n2️⃣ Testing API endpoints...');
  
  const endpoints = [
    { path: '/api/biometric-devices', name: 'Biometric Devices API' },
    { path: '/api/attendance?employeeId=8&month=11&year=2025', name: 'Attendance API' }
  ];

  for (const endpoint of endpoints) {
    console.log(`\n   Testing: ${endpoint.name}`);
    console.log(`   Path: ${endpoint.path}`);
    const result = await testEndpoint(endpoint.path);
    results.endpoints[endpoint.path] = result;
    
    if (result.success) {
      if (result.status === 401 || result.status === 403) {
        console.log(`   ⚠️  Endpoint exists but requires authentication (Status: ${result.status})`);
        console.log(`   ✅ This is normal - endpoint is working, just needs login`);
      } else if (result.status === 200) {
        console.log(`   ✅ Endpoint is working (Status: ${result.status})`);
      } else {
        console.log(`   ⚠️  Endpoint returned status: ${result.status}`);
      }
    } else {
      console.log(`   ❌ Endpoint failed: ${result.error}`);
      if (result.code === 'ECONNREFUSED') {
        console.log(`   💡 Connection refused - server might not be running or port is wrong`);
      } else if (result.code === 'ETIMEDOUT') {
        console.log(`   💡 Request timeout - server might be overloaded or network issue`);
      } else if (result.code === 'ENOTFOUND') {
        console.log(`   💡 Host not found - check BASE_URL environment variable`);
      }
    }
  }

  // Summary
  console.log('\n\n📊 Summary:');
  console.log(`   Server Reachable: ${results.serverReachable ? '✅ Yes' : '❌ No'}`);
  
  const workingEndpoints = Object.values(results.endpoints).filter(r => r.success).length;
  const totalEndpoints = Object.keys(results.endpoints).length;
  console.log(`   Working Endpoints: ${workingEndpoints}/${totalEndpoints}`);
  
  if (!results.serverReachable) {
    console.log('\n🔧 Recommended Actions:');
    console.log('   1. Start the server: npm run dev');
    console.log('   2. Check if port is in use: netstat -ano | findstr :3000 (Windows)');
    console.log('   3. Check server logs for errors');
    console.log('   4. Verify .env file exists and has correct configuration');
  } else if (workingEndpoints < totalEndpoints) {
    console.log('\n🔧 Recommended Actions:');
    console.log('   1. Check server logs for API route errors');
    console.log('   2. Verify authentication is working');
    console.log('   3. Check database connection');
    console.log('   4. Review API route handlers in server/routes.ts');
  }

  return results;
}

// Run diagnostics
runDiagnostics().then(() => {
  console.log('\n✅ Diagnostic complete\n');
  process.exit(0);
}).catch((error) => {
  console.error('\n❌ Diagnostic failed:', error);
  process.exit(1);
});

