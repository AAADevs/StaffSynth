import mongoose from 'mongoose';

// Use MONGODB_URI environment variable (fallback to DATABASE_URL for backward compatibility)
let databaseUrl = process.env.MONGODB_URI || process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error(
    "MONGODB_URI must be set. Did you forget to provision a database?",
  );
}

// In local/development environment, ensure we use "test" database
// In production, ensure we use "staffsynth" database
if (process.env.NODE_ENV === 'development' || process.env.NODE_ENV !== 'production') {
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
} else if (process.env.NODE_ENV === 'production') {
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

// MongoDB connection
export const connectDB = async () => {
  // If already connected, return immediately
  if (isConnected && mongoose.connection.readyState === 1) {
    return;
  }

  // If connection is in progress, wait for it
  if (connectionPromise) {
    return connectionPromise;
  }

  connectionPromise = (async () => {
    try {
      // If connection exists but is not ready, close it first
      if (mongoose.connection.readyState !== 0) {
        await mongoose.connection.close();
      }

      // Set connection options for better error handling and serverless compatibility
      const options = {
        serverSelectionTimeoutMS: 10000, // 10s timeout for Vercel
        socketTimeoutMS: 45000, // Close sockets after 45s of inactivity
        maxPoolSize: 10, // Maintain up to 10 socket connections
        minPoolSize: 2, // Maintain at least 2 socket connections (increased for stability)
        dbName: process.env.NODE_ENV === 'production' ? 'staffsynth' : (process.env.NODE_ENV === 'development' ? 'test' : undefined), // Explicitly use "staffsynth" in production, "test" in development
      };

      await mongoose.connect(databaseUrl, options);
      isConnected = true;
      isMongoReady = true; // Set ready flag on successful initial connection
      const dbName = mongoose.connection.db?.databaseName || 'unknown';
      console.log(`MongoDB connected successfully to database: ${dbName}`);
      
      // Handle connection events (only set once)
      if (!mongoose.connection.listeners('error').length) {
        mongoose.connection.on('error', (err) => {
          console.error('MongoDB connection error:', err);
          isConnected = false;
          isMongoReady = false; // Set ready flag to false on error
        });

        mongoose.connection.on('disconnected', () => {
          console.warn('MongoDB disconnected');
          isConnected = false;
          isMongoReady = false; // Set ready flag to false on disconnect
        });

        mongoose.connection.on('reconnected', () => {
          console.log('MongoDB reconnected successfully');
          isConnected = true;
          isMongoReady = true; // Set ready flag to true on reconnection
        });
      }

    } catch (error: any) {
      isConnected = false;
      isMongoReady = false; // Set ready flag to false on connection failure
      connectionPromise = null;
      console.error('MongoDB connection error:', error.message);
      throw error;
    }
  })();

  return connectionPromise;
};

// Export mongoose instance
export { mongoose };