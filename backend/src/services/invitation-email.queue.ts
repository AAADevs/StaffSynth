import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";
import logger from "../common/logger";
import {
  deliverInvitationEmail,
  InvitationEmailPayload,
  sendInvitationEmail,
} from "./invitation-email.service";

const QUEUE_NAME = "invitation_email";
const MAX_ATTEMPTS = 3;

export type InvitationEmailJobData =
  | { kind: "full"; tenantId: string; userId: string }
  | { kind: "deliver"; invite: InvitationEmailPayload };

type MemoryJob = {
  id: string;
  data: InvitationEmailJobData;
  attempts: number;
};

let bullQueue: Queue<InvitationEmailJobData> | null = null;
let bullWorker: Worker<InvitationEmailJobData> | null = null;

const memoryQueue: MemoryJob[] = [];
const pendingMemoryKeys = new Set<string>();
let memoryProcessing = false;

function jobKey(data: InvitationEmailJobData) {
  if (data.kind === "full") {
    return `full:${data.tenantId}:${data.userId}`;
  }
  return `deliver:${data.invite.email}:${data.invite.setupUrl}`;
}

async function processInvitationEmailJob(data: InvitationEmailJobData) {
  if (data.kind === "deliver") {
    await deliverInvitationEmail(data.invite);
    return;
  }

  await sendInvitationEmail(data.tenantId, data.userId);
}

async function drainMemoryQueue() {
  if (memoryProcessing) return;
  memoryProcessing = true;

  while (memoryQueue.length > 0) {
    const job = memoryQueue[0];

    try {
      await processInvitationEmailJob(job.data);
      memoryQueue.shift();
      pendingMemoryKeys.delete(jobKey(job.data));
    } catch (error) {
      job.attempts += 1;

      if (job.attempts >= MAX_ATTEMPTS) {
        memoryQueue.shift();
        pendingMemoryKeys.delete(jobKey(job.data));
        logger.error("Invitation email job failed after retries", {
          jobId: job.id,
          attempts: job.attempts,
          error: error instanceof Error ? error.message : String(error),
        });
        continue;
      }

      const delayMs = 1000 * Math.pow(2, job.attempts - 1);
      logger.warn("Invitation email job failed, retrying", {
        jobId: job.id,
        attempts: job.attempts,
        delayMs,
        error: error instanceof Error ? error.message : String(error),
      });

      memoryQueue.shift();
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      memoryQueue.unshift(job);
    }
  }

  memoryProcessing = false;
}

function enqueueInMemory(data: InvitationEmailJobData) {
  const key = jobKey(data);
  if (pendingMemoryKeys.has(key)) {
    return;
  }

  pendingMemoryKeys.add(key);
  memoryQueue.push({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    data,
    attempts: 0,
  });

  void drainMemoryQueue();
}

async function enqueueBullJob(data: InvitationEmailJobData) {
  await bullQueue!.add("send", data, {
    attempts: MAX_ATTEMPTS,
    backoff: { type: "exponential", delay: 2000 },
    removeOnComplete: 100,
    removeOnFail: 100,
    jobId: `${jobKey(data)}:${Date.now()}`,
  });
}

export function enqueueInvitationEmail(tenantId: string, userId: string) {
  const data: InvitationEmailJobData = { kind: "full", tenantId, userId };

  if (bullQueue) {
    void enqueueBullJob(data).catch((error) => {
      logger.error("Failed to enqueue invitation email job", {
        tenantId,
        userId,
        error: error instanceof Error ? error.message : String(error),
      });
      enqueueInMemory(data);
    });
    return;
  }

  enqueueInMemory(data);
}

export function enqueueInvitationDelivery(invite: InvitationEmailPayload) {
  const data: InvitationEmailJobData = { kind: "deliver", invite };

  if (bullQueue) {
    void enqueueBullJob(data).catch((error) => {
      logger.error("Failed to enqueue invitation delivery job", {
        email: invite.email,
        error: error instanceof Error ? error.message : String(error),
      });
      enqueueInMemory(data);
    });
    return;
  }

  enqueueInMemory(data);
}

export function initInvitationEmailQueue() {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) {
    logger.info('Invitation email queue initialized in "In-Memory Mode" (set REDIS_URL for BullMQ)');
    return;
  }

  const connection = new IORedis(redisUrl, {
    maxRetriesPerRequest: null,
  });

  bullQueue = new Queue<InvitationEmailJobData>(QUEUE_NAME, { connection });

  bullWorker = new Worker<InvitationEmailJobData>(
    QUEUE_NAME,
    async (job) => {
      await processInvitationEmailJob(job.data);
    },
    {
      connection,
      concurrency: 1,
    },
  );

  bullWorker.on("completed", (job) => {
    logger.info("Invitation email job completed", {
      jobId: job.id,
      kind: job.data.kind,
    });
  });

  bullWorker.on("failed", (job, error) => {
    logger.error("Invitation email job failed", {
      jobId: job?.id,
      kind: job?.data.kind,
      error: error.message,
    });
  });

  logger.info("Invitation email queue initialized with BullMQ");
}

export async function closeInvitationEmailQueue() {
  await Promise.all([
    bullWorker?.close(),
    bullQueue?.close(),
  ]);
}
