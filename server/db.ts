import mongoose from 'mongoose';

// Use MONGODB_URI environment variable (fallback to DATABASE_URL for backward compatibility)
const databaseUrl = process.env.MONGODB_URI || process.env.DATABASE_URL;

if (!databaseUrl) {
  throw new Error(
    "MONGODB_URI must be set. Did you forget to provision a database?",
  );
}

// Cache connection state
let isConnected = false;
let connectionPromise: Promise<void> | null = null;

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
        minPoolSize: 1, // Maintain at least 1 socket connection
      };

      await mongoose.connect(databaseUrl, options);
      isConnected = true;
      console.log('MongoDB connected successfully');
      
      // Handle connection events (only set once)
      if (!mongoose.connection.listeners('error').length) {
        mongoose.connection.on('error', (err) => {
          console.error('MongoDB connection error:', err);
          isConnected = false;
        });

        mongoose.connection.on('disconnected', () => {
          console.warn('MongoDB disconnected');
          isConnected = false;
        });

        mongoose.connection.on('reconnected', () => {
          console.log('MongoDB reconnected successfully');
          isConnected = true;
        });
      }

    } catch (error: any) {
      isConnected = false;
      connectionPromise = null;
      console.error('MongoDB connection error:', error.message);
      throw error;
    }
  })();

  return connectionPromise;
};

// Export mongoose instance
export { mongoose };