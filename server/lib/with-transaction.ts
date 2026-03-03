import mongoose, { type ClientSession } from 'mongoose';

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 200;

function isRetryableError(error: any): boolean {
  const msg = error?.message || '';
  const code = error?.code;
  // MongoDB transient transaction errors / write conflicts
  return (
    code === 112 || // WriteConflict
    code === 251 || // TransactionAborted  
    msg.includes('Write conflict') ||
    msg.includes('TransientTransactionError') ||
    error?.errorLabels?.includes('TransientTransactionError')
  );
}

export async function withTransaction<T>(
  operation: (session: ClientSession) => Promise<T>,
  existingSession?: ClientSession
): Promise<T> {
  if (existingSession) {
    return operation(existingSession);
  }

  let lastError: any;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    const session = await mongoose.startSession();
    session.startTransaction();

    try {
      const result = await operation(session);
      await session.commitTransaction();
      return result;
    } catch (error: any) {
      await session.abortTransaction().catch(() => {});
      lastError = error;

      if (isRetryableError(error) && attempt < MAX_RETRIES - 1) {
        // Wait with jitter before retrying
        const delay = RETRY_DELAY_MS * (attempt + 1) + Math.random() * 100;
        await new Promise(r => setTimeout(r, delay));
        continue;
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }

  throw lastError;
}
