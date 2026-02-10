## GitHub Copilot Chat

- Extension: 0.37.1 (prod)
- VS Code: 1.109.0 (bdd88df003631aaa0bcbe057cb0a940b80a476fa)
- OS: win32 10.0.19045 x64
- GitHub Account: adnandawoodkhan

## Network

User Settings:
```json
  "http.systemCertificatesNode": true,
  "github.copilot.advanced.debug.useElectronFetcher": true,
  "github.copilot.advanced.debug.useNodeFetcher": false,
  "github.copilot.advanced.debug.useNodeFetchFetcher": true
```

Connecting to https://api.github.com:
- DNS ipv4 Lookup: 20.207.73.85 (3 ms)
- DNS ipv6 Lookup: Error (7 ms): getaddrinfo ENOTFOUND api.github.com
- Proxy URL: None (1 ms)
- Electron fetch (configured): Error (3 ms): Error: net::ERR_CONNECTION_FAILED
	at SimpleURLLoaderWrapper.<anonymous> (node:electron/js2c/utility_init:2:10684)
	at SimpleURLLoaderWrapper.emit (node:events:519:28)
  [object Object]
  {"is_request_error":true,"network_process_crashed":false}
- Node.js https: Error (25 ms): Error: connect ENOBUFS 20.207.73.85:443 - Local (undefined:undefined)
	at internalConnect (node:net:1110:16)
	at defaultTriggerAsyncIdScope (node:internal/async_hooks:472:18)
	at GetAddrInfoReqWrap.emitLookup [as callback] (node:net:1523:9)
	at GetAddrInfoReqWrap.onlookupall [as oncomplete] (node:dns:134:8)
- Node.js fetch: Error (30 ms): TypeError: fetch failed
	at node:internal/deps/undici/undici:14900:13
	at process.processTicksAndRejections (node:internal/process/task_queues:105:5)
	at async n._fetch (c:\Users\PC\.vscode\extensions\github.copilot-chat-0.37.1\dist\extension.js:4753:26157)
	at async n.fetch (c:\Users\PC\.vscode\extensions\github.copilot-chat-0.37.1\dist\extension.js:4753:25805)
	at async d (c:\Users\PC\.vscode\extensions\github.copilot-chat-0.37.1\dist\extension.js:4785:190)
	at async vA.h (file:///c:/Users/PC/AppData/Local/Programs/Microsoft%20VS%20Code/bdd88df003/resources/app/out/vs/workbench/api/node/extensionHostProcess.js:116:41743)
  Error: connect ENOBUFS 20.207.73.85:443 - Local (undefined:undefined)
  	at internalConnect (node:net:1110:16)
  	at defaultTriggerAsyncIdScope (node:internal/async_hooks:472:18)
  	at GetAddrInfoReqWrap.emitLookup [as callback] (node:net:1523:9)
  	at GetAddrInfoReqWrap.onlookupall [as oncomplete] (node:dns:134:8)

Connecting to https://api.githubcopilot.com/_ping:
- DNS ipv4 Lookup: Error (5 ms): getaddrinfo EAI_AGAIN api.githubcopilot.com
- DNS ipv6 Lookup: Error (9 ms): getaddrinfo ENOTFOUND api.githubcopilot.com
- Proxy URL: None (22 ms)
- Electron fetch (configured): Error (5 ms): Error: net::ERR_CONNECTION_FAILED
	at SimpleURLLoaderWrapper.<anonymous> (node:electron/js2c/utility_init:2:10684)
	at SimpleURLLoaderWrapper.emit (node:events:519:28)
  [object Object]
  {"is_request_error":true,"network_process_crashed":false}
- Node.js https: Error (26 ms): Error: connect ENOBUFS 140.82.113.22:443 - Local (undefined:undefined)
	at internalConnect (node:net:1110:16)
	at defaultTriggerAsyncIdScope (node:internal/async_hooks:472:18)
	at GetAddrInfoReqWrap.emitLookup [as callback] (node:net:1523:9)
	at GetAddrInfoReqWrap.onlookupall [as oncomplete] (node:dns:134:8)
- Node.js fetch: Error (35 ms): TypeError: fetch failed
	at node:internal/deps/undici/undici:14900:13
	at process.processTicksAndRejections (node:internal/process/task_queues:105:5)
	at async n._fetch (c:\Users\PC\.vscode\extensions\github.copilot-chat-0.37.1\dist\extension.js:4753:26157)
	at async n.fetch (c:\Users\PC\.vscode\extensions\github.copilot-chat-0.37.1\dist\extension.js:4753:25805)
	at async d (c:\Users\PC\.vscode\extensions\github.copilot-chat-0.37.1\dist\extension.js:4785:190)
	at async vA.h (file:///c:/Users/PC/AppData/Local/Programs/Microsoft%20VS%20Code/bdd88df003/resources/app/out/vs/workbench/api/node/extensionHostProcess.js:116:41743)
  Error: connect ENOBUFS 140.82.113.22:443 - Local (undefined:undefined)
  	at internalConnect (node:net:1110:16)
  	at defaultTriggerAsyncIdScope (node:internal/async_hooks:472:18)
  	at GetAddrInfoReqWrap.emitLookup [as callback] (node:net:1523:9)
  	at GetAddrInfoReqWrap.onlookupall [as oncomplete] (node:dns:134:8)

Connecting to https://copilot-proxy.githubusercontent.com/_ping:
- DNS ipv4 Lookup: 4.237.22.41 (15 ms)
- DNS ipv6 Lookup: Error (7 ms): getaddrinfo ENOTFOUND copilot-proxy.githubusercontent.com
- Proxy URL: None (13 ms)
- Electron fetch (configured): Error (7 ms): Error: net::ERR_CONNECTION_FAILED
	at SimpleURLLoaderWrapper.<anonymous> (node:electron/js2c/utility_init:2:10684)
	at SimpleURLLoaderWrapper.emit (node:events:519:28)
  [object Object]
  {"is_request_error":true,"network_process_crashed":false}
- Node.js https: Error (29 ms): Error: connect ENOBUFS 4.237.22.41:443 - Local (undefined:undefined)
	at internalConnect (node:net:1110:16)
	at defaultTriggerAsyncIdScope (node:internal/async_hooks:472:18)
	at GetAddrInfoReqWrap.emitLookup [as callback] (node:net:1523:9)
	at GetAddrInfoReqWrap.onlookupall [as oncomplete] (node:dns:134:8)
- Node.js fetch: Error (31 ms): TypeError: fetch failed
	at node:internal/deps/undici/undici:14900:13
	at process.processTicksAndRejections (node:internal/process/task_queues:105:5)
	at async n._fetch (c:\Users\PC\.vscode\extensions\github.copilot-chat-0.37.1\dist\extension.js:4753:26157)
	at async n.fetch (c:\Users\PC\.vscode\extensions\github.copilot-chat-0.37.1\dist\extension.js:4753:25805)
	at async d (c:\Users\PC\.vscode\extensions\github.copilot-chat-0.37.1\dist\extension.js:4785:190)
	at async vA.h (file:///c:/Users/PC/AppData/Local/Programs/Microsoft%20VS%20Code/bdd88df003/resources/app/out/vs/workbench/api/node/extensionHostProcess.js:116:41743)
  Error: connect ENOBUFS 4.237.22.41:443 - Local (undefined:undefined)
  	at internalConnect (node:net:1110:16)
  	at defaultTriggerAsyncIdScope (node:internal/async_hooks:472:18)
  	at GetAddrInfoReqWrap.emitLookup [as callback] (node:net:1523:9)
  	at GetAddrInfoReqWrap.onlookupall [as oncomplete] (node:dns:134:8)

Connecting to https://mobile.events.data.microsoft.com: Error (2 ms): Error: net::ERR_CONNECTION_FAILED
	at SimpleURLLoaderWrapper.<anonymous> (node:electron/js2c/utility_init:2:10684)
	at SimpleURLLoaderWrapper.emit (node:events:519:28)
  [object Object]
  {"is_request_error":true,"network_process_crashed":false}
Connecting to https://dc.services.visualstudio.com: Error (20 ms): Error: net::ERR_CONNECTION_FAILED
	at SimpleURLLoaderWrapper.<anonymous> (node:electron/js2c/utility_init:2:10684)
	at SimpleURLLoaderWrapper.emit (node:events:519:28)
  [object Object]
  {"is_request_error":true,"network_process_crashed":false}
Connecting to https://copilot-telemetry.githubusercontent.com/_ping: Error (23 ms): Error: connect ENOBUFS 140.82.113.22:443 - Local (undefined:undefined)
	at internalConnect (node:net:1110:16)
	at defaultTriggerAsyncIdScope (node:internal/async_hooks:472:18)
	at GetAddrInfoReqWrap.emitLookup [as callback] (node:net:1523:9)
	at GetAddrInfoReqWrap.onlookupall [as oncomplete] (node:dns:134:8)
Connecting to https://copilot-telemetry.githubusercontent.com/_ping: Error (28 ms): Error: connect ENOBUFS 140.82.113.22:443 - Local (undefined:undefined)
	at internalConnect (node:net:1110:16)
	at defaultTriggerAsyncIdScope (node:internal/async_hooks:472:18)
	at GetAddrInfoReqWrap.emitLookup [as callback] (node:net:1523:9)
	at GetAddrInfoReqWrap.onlookupall [as oncomplete] (node:dns:134:8)
Connecting to https://default.exp-tas.com: Error (23 ms): Error: connect ENOBUFS 13.107.5.93:443 - Local (undefined:undefined)
	at internalConnect (node:net:1110:16)
	at defaultTriggerAsyncIdScope (node:internal/async_hooks:472:18)
	at GetAddrInfoReqWrap.emitLookup [as callback] (node:net:1523:9)
	at GetAddrInfoReqWrap.onlookupall [as oncomplete] (node:dns:134:8)

Number of system certificates: 139

## Documentation

In corporate networks: [Troubleshooting firewall settings for GitHub Copilot](https://docs.github.com/en/copilot/troubleshooting-github-copilot/troubleshooting-firewall-settings-for-github-copilot).