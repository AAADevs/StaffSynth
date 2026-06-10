import mongoose from 'mongoose';
// #region agent log
fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/db.ts:1',message:'db module loaded',data:{nodeEnv:process.env.NODE_ENV ?? null},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H1'})}).catch(()=>{});
fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/db.ts:2',message:'fetch availability',data:{hasFetch:typeof fetch === 'function'},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H5'})}).catch(()=>{});
// #endregion

// ============================================================================
// RETRY/FALLBACK CONFIGURATION
// Configurable via environment variables:
//   MONGODB_MAX_RETRIES (default: 5)
//   MONGODB_INITIAL_DELAY_MS (default: 1000)
//   MONGODB_MAX_DELAY_MS (default: 30000)
// ============================================================================
const RETRY_CONFIG = {
  maxRetries: parseInt(process.env.MONGODB_MAX_RETRIES || '5', 10),
  initialDelayMs: parseInt(process.env.MONGODB_INITIAL_DELAY_MS || '1000', 10),
  maxDelayMs: parseInt(process.env.MONGODB_MAX_DELAY_MS || '30000', 10),
  backoffMultiplier: 2,             // Exponential backoff multiplier
  retryableErrors: [                // Error patterns that should trigger retry
    'ESERVFAIL',                    // DNS server failure
    'ENOTFOUND',                    // DNS lookup failed
    'ETIMEDOUT',                    // Connection timed out
    'ECONNREFUSED',                 // Connection refused
    'ECONNRESET',                   // Connection reset
    'EAI_AGAIN',                    // DNS temporary failure
    'ENETUNREACH',                  // Network unreachable
    'MongoNetworkError',            // Generic network error
    'MongoServerSelectionError',    // Server selection timeout
    'queryTxt',                     // SRV record lookup failure
    'getaddrinfo',                  // Address resolution failure
    'socket hang up',               // Socket disconnection
  ],
};

// Helper: Check if error is retryable
function isRetryableError(error: any): boolean {
  const errorMessage = error?.message || error?.toString() || '';
  const errorName = error?.name || '';
  const errorCode = error?.code || '';
  
  return RETRY_CONFIG.retryableErrors.some(pattern => 
    errorMessage.includes(pattern) || 
    errorName.includes(pattern) || 
    errorCode === pattern
  );
}

// Helper: Calculate delay with exponential backoff
function calculateRetryDelay(attempt: number): number {
  const delay = RETRY_CONFIG.initialDelayMs * Math.pow(RETRY_CONFIG.backoffMultiplier, attempt - 1);
  // Add jitter (±20%) to prevent thundering herd
  const jitter = delay * 0.2 * (Math.random() - 0.5);
  return Math.min(delay + jitter, RETRY_CONFIG.maxDelayMs);
}

// Helper: Sleep for specified milliseconds
function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Use MONGODB_URI environment variable (fallback to DATABASE_URL for backward compatibility)
// **CRITICAL**: Prefer MONGODB_URI_NOSRV (explicit host list) over MONGODB_URI (SRV) to avoid
// continuous DNS lookups and queryTxt ESERVFAIL errors. SRV requires periodic TXT/SRV record
// lookups; explicit host lists do not.
let databaseUrl = process.env.MONGODB_URI_NOSRV || 
                 process.env.MONGODB_URI_LEGACY || 
                 process.env.MONGODB_URI_ALT || 
                 process.env.MONGODB_URI || 
                 process.env.DATABASE_URL;
// Legacy fallback: if only SRV URI is available, track that we'll need it
const hasSrvUri = process.env.MONGODB_URI && process.env.MONGODB_URI.includes('mongodb+srv');
const hasNonSrvUri = process.env.MONGODB_URI_NOSRV || process.env.MONGODB_URI_LEGACY || process.env.MONGODB_URI_ALT;
const explicitNoSrvFallback = process.env.MONGODB_URI_NOSRV || process.env.MONGODB_URI_LEGACY || process.env.MONGODB_URI_ALT;
let fallbackTried = false;
// #region agent log
try {
  const parsed = new URL(databaseUrl || 'http://invalid.local');
  fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/db.ts:6',message:'databaseUrl parsed',data:{host:parsed.host,pathname:parsed.pathname},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H2'})}).catch(()=>{});
} catch (e:any) {
  fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/db.ts:10',message:'databaseUrl parse failed',data:{hasUrl:Boolean(databaseUrl),error:e?.message||'parse_error'},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H2'})}).catch(()=>{});
}
// #endregion

if (!databaseUrl) {
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "MONGODB_URI must be set. Did you forget to provision a database?",
    );
  }
  console.warn(
    "[DEV MODE] MONGODB_URI not set — skipping MongoDB (API data comes from PG backend if configured).",
  );
}

// Log URI strategy for debugging
if (hasNonSrvUri && !hasSrvUri) {
  console.log('✓ Using explicit non-SRV URI (MONGODB_URI_NOSRV) - avoids DNS SRV/TXT lookups');
} else if (hasNonSrvUri && hasSrvUri) {
  console.log('✓ Explicit non-SRV URI (MONGODB_URI_NOSRV) available and preferred over SRV - avoids DNS SRV/TXT lookups');
} else if (hasSrvUri) {
  console.warn('⚠️ Using SRV URI (MONGODB_URI with mongodb+srv://) - will perform periodic DNS SRV/TXT lookups. Consider setting MONGODB_URI_NOSRV for reliable DNS-free operation.');
}

// In local/development environment, ensure we use "test" database
// In production, ensure we use "staffsynth" database
if (databaseUrl && (process.env.NODE_ENV === 'development' || process.env.NODE_ENV !== 'production')) {
  // Development: Use "test" database
  // Parse the connection string and ensure it uses "test" database
  try {
    const url = new URL(databaseUrl);
    // If no database is specified or it's not "test", change it to "test"
    const pathParts = url.pathname.split('/').filter(p => p);
    if (pathParts.length === 0 || (pathParts.length > 0 && pathParts[0] !== 'test')) {
      url.pathname = '/test';
      databaseUrl = url.toString();
      console.log('🔧 Using "test" database for local development');
    }
  } catch (e) {
    // If URL parsing fails, try string manipulation for MongoDB connection strings
    // MongoDB connection strings format: mongodb+srv://user:pass@host/dbname?options
    if (databaseUrl.includes('mongodb+srv://') || databaseUrl.includes('mongodb://')) {
      // Check if database name is specified
      const dbMatch = databaseUrl.match(/\/([^?\/]+)(\?|$)/);
      if (!dbMatch || dbMatch[1] !== 'test') {
        // Replace database name with "test" or add it if missing
        if (dbMatch) {
          databaseUrl = databaseUrl.replace(`/${dbMatch[1]}`, '/test');
        } else {
          // No database specified, add /test before query string
          const queryIndex = databaseUrl.indexOf('?');
          if (queryIndex > 0) {
            databaseUrl = databaseUrl.slice(0, queryIndex) + '/test' + databaseUrl.slice(queryIndex);
          } else {
            databaseUrl = databaseUrl + '/test';
          }
        }
        console.log('🔧 Using "test" database for local development');
      }
    }
  }
} else if (databaseUrl && process.env.NODE_ENV === 'production') {
  // Production: Use "staffsynth" database
  try {
    const url = new URL(databaseUrl);
    const pathParts = url.pathname.split('/').filter(p => p);
    if (pathParts.length === 0 || (pathParts.length > 0 && pathParts[0] !== 'staffsynth')) {
      url.pathname = '/staffsynth';
      databaseUrl = url.toString();
      console.log('🔧 Using "staffsynth" database for production');
    }
  } catch (e) {
    // If URL parsing fails, try string manipulation for MongoDB connection strings
    if (databaseUrl.includes('mongodb+srv://') || databaseUrl.includes('mongodb://')) {
      const dbMatch = databaseUrl.match(/\/([^?\/]+)(\?|$)/);
      if (!dbMatch || dbMatch[1] !== 'staffsynth') {
        if (dbMatch) {
          databaseUrl = databaseUrl.replace(`/${dbMatch[1]}`, '/staffsynth');
        } else {
          const queryIndex = databaseUrl.indexOf('?');
          if (queryIndex > 0) {
            databaseUrl = databaseUrl.slice(0, queryIndex) + '/staffsynth' + databaseUrl.slice(queryIndex);
          } else {
            databaseUrl = databaseUrl + '/staffsynth';
          }
        }
        console.log('🔧 Using "staffsynth" database for production');
      }
    }
  }
}

// Cache connection state
let isConnected = false;
let connectionPromise: Promise<void> | null = null;

// Global MongoDB readiness flag
// Set to true ONLY on successful initial connection AND on 'reconnected'
// Set to false on 'disconnected' or 'error'
export let isMongoReady = false;

// MongoDB connection with retry logic
export const connectDB = async () => {
  if (!databaseUrl) {
    return;
  }
  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/db.ts:connectDB',message:'connectDB entry',data:{isConnected,readyState:mongoose.connection.readyState,hasPromise:Boolean(connectionPromise)},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H3'})}).catch(()=>{});
  // #endregion
  // If already connected, return immediately
  if (isConnected && mongoose.connection.readyState === 1) {
    return;
  }

  // If connection is in progress, wait for it
  if (connectionPromise) {
    return connectionPromise;
  }

  connectionPromise = (async () => {
    let lastError: any = null;
    
    for (let attempt = 1; attempt <= RETRY_CONFIG.maxRetries; attempt++) {
      try {
        // If connection exists but is not ready, close it first
        if (mongoose.connection.readyState !== 0) {
          await mongoose.connection.close().catch(() => {});
        }

        // Set connection options for better error handling and serverless compatibility
        const options = {
          serverSelectionTimeoutMS: 15000, // Increased to 15s for DNS retry scenarios
          socketTimeoutMS: 45000, // Close sockets after 45s of inactivity
          maxPoolSize: 10, // Maintain up to 10 socket connections
          minPoolSize: 2, // Maintain at least 2 socket connections (increased for stability)
          // dbName: process.env.NODE_ENV === 'production' ? 'staffsynth' : (process.env.NODE_ENV === 'development' ? 'test' : undefined),
          dbName: 'test',
          retryWrites: true, // Enable retry writes for transient failures
          retryReads: true,  // Enable retry reads for transient failures
        };

        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/db.ts:connect-attempt',message:'connectDB attempting',data:{attempt,maxRetries:RETRY_CONFIG.maxRetries,dbName:options.dbName||null},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H1'})}).catch(()=>{});
        // #endregion
        
        if (attempt > 1) {
          console.log(`🔄 MongoDB connection attempt ${attempt}/${RETRY_CONFIG.maxRetries}...`);
        }
        
        await mongoose.connect(databaseUrl as string, options);
        isConnected = true;
        isMongoReady = true; // Set ready flag on successful initial connection
        const dbName = mongoose.connection.db?.databaseName || 'unknown';
        
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/db.ts:connect-success',message:'connectDB success',data:{attempt,dbName,readyState:mongoose.connection.readyState},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H1'})}).catch(()=>{});
        // #endregion
        
        if (attempt > 1) {
          console.log(`✅ MongoDB connected successfully after ${attempt} attempts to database: ${dbName}`);
        } else {
          console.log(`MongoDB connected successfully to database: ${dbName}`);
        }
        
        // Handle connection events (only set once)
        setupConnectionEventHandlers();
        
        return; // Success - exit retry loop
        
      } catch (error: any) {
        lastError = error;
        const errorMsg = error?.message || 'Unknown error';
        
        // #region agent log
        fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/db.ts:connect-error',message:'connectDB attempt failed',data:{attempt,error:errorMsg,isRetryable:isRetryableError(error)},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H1'})}).catch(()=>{});
        // #endregion
        
        // If this looks like an SRV/TXT DNS failure and we have an explicit non-SRV fallback, try it once
        const looksLikeSrvFailure = String(errorMsg || '').includes('queryTxt') || String(errorMsg || '').includes('ESERVFAIL') || String(databaseUrl || '').includes('.mongodb.net') || String(databaseUrl || '').includes('mongodb+srv');
        if (looksLikeSrvFailure && explicitNoSrvFallback && !fallbackTried) {
          console.warn('Detected SRV/TXT DNS failure; attempting explicit non-SRV fallback URI...');
          databaseUrl = explicitNoSrvFallback;
          fallbackTried = true;
          // immediate retry without counting this as a terminal failure
          await sleep(500);
          continue;
        }

        // Check if error is retryable and we have attempts left
        if (isRetryableError(error) && attempt < RETRY_CONFIG.maxRetries) {
          const delayMs = calculateRetryDelay(attempt);
          console.warn(`⚠️ MongoDB connection attempt ${attempt}/${RETRY_CONFIG.maxRetries} failed: ${errorMsg}`);
          console.log(`   Retrying in ${Math.round(delayMs / 1000)} seconds...`);
          await sleep(delayMs);
          continue; // Retry
        }
        
        // Non-retryable error or max retries reached
        isConnected = false;
        isMongoReady = false;
        connectionPromise = null;
        
        if (attempt >= RETRY_CONFIG.maxRetries) {
          console.error(`❌ MongoDB connection failed after ${RETRY_CONFIG.maxRetries} attempts: ${errorMsg}`);
        } else {
          console.error(`❌ MongoDB connection failed (non-retryable): ${errorMsg}`);
        }
        
        throw error;
      }
    }
    
    // Should not reach here, but just in case
    if (lastError) {
      throw lastError;
    }
  })();

  return connectionPromise;
};

// Setup connection event handlers (only once)
function setupConnectionEventHandlers() {
  if (mongoose.connection.listeners('error').length > 0) {
    return; // Already set up
  }
  
  mongoose.connection.on('error', (err) => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/db.ts:event-error',message:'mongoose error event',data:{error:err?.message||'error'},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H4'})}).catch(()=>{});
    // #endregion
    console.error('MongoDB connection error:', err);
    isConnected = false;
    isMongoReady = false;
    
    // Attempt reconnection for retryable errors
    if (isRetryableError(err)) {
      console.log('🔄 Attempting automatic reconnection...');
      connectionPromise = null; // Reset to allow new connection attempt
      // Don't await - let it happen in background
      connectDB().catch(e => console.error('Reconnection failed:', e?.message));
    }
  });

  mongoose.connection.on('disconnected', () => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/db.ts:event-disconnected',message:'mongoose disconnected event',data:{},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H4'})}).catch(()=>{});
    // #endregion
    console.warn('MongoDB disconnected');
    isConnected = false;
    isMongoReady = false;
  });

  mongoose.connection.on('reconnected', () => {
    // #region agent log
    fetch('http://127.0.0.1:7242/ingest/d69a7e8f-bedc-4822-90ce-ce6aa1125ccf',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'server/db.ts:event-reconnected',message:'mongoose reconnected event',data:{},timestamp:Date.now(),sessionId:'debug-session',runId:'pre-fix',hypothesisId:'H4'})}).catch(()=>{});
    // #endregion
    console.log('MongoDB reconnected successfully');
    isConnected = true;
    isMongoReady = true;
  });
}

// ============================================================================
// UTILITY EXPORTS
// ============================================================================

// Health check function - useful for readiness probes
export async function checkMongoHealth(): Promise<{ healthy: boolean; latencyMs?: number; error?: string }> {
  const startTime = Date.now();
  try {
    if (mongoose.connection.readyState !== 1) {
      return { healthy: false, error: 'Not connected' };
    }
    // Ping the database
    await mongoose.connection.db?.admin().ping();
    return { healthy: true, latencyMs: Date.now() - startTime };
  } catch (error: any) {
    return { healthy: false, error: error?.message || 'Ping failed', latencyMs: Date.now() - startTime };
  }
}

// Force reconnection (useful for manual intervention)
export async function forceReconnect(): Promise<void> {
  console.log('🔄 Forcing MongoDB reconnection...');
  isConnected = false;
  isMongoReady = false;
  connectionPromise = null;
  
  try {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close().catch(() => {});
    }
  } catch (e) {
    // Ignore close errors
  }
  
  await connectDB();
}

// Get current connection status
export function getConnectionStatus(): {
  isConnected: boolean;
  isReady: boolean;
  readyState: number;
  readyStateDescription: string;
} {
  const stateDescriptions: Record<number, string> = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  
  return {
    isConnected,
    isReady: isMongoReady,
    readyState: mongoose.connection.readyState,
    readyStateDescription: stateDescriptions[mongoose.connection.readyState] || 'unknown',
  };
}

// Export mongoose instance
export { mongoose };

// Lightweight global handlers to surface promise rejection problems clearly
// These reduce noisy PromiseRejectionHandledWarning by logging context when rejections are unhandled.
if (typeof process !== 'undefined' && process && process.on) {
  process.on('unhandledRejection', (reason, promise) => {
    try {
      console.error('Unhandled Promise Rejection at:', promise, 'reason:', reason);
    } catch (e) {
      // swallow
    }
  });

  process.on('rejectionHandled', (promise) => {
    try {
      console.warn('Promise rejection was handled asynchronously for:', promise);
    } catch (e) {
      // swallow
    }
  });
}