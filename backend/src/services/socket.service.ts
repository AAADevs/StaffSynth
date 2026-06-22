import { Server } from 'socket.io';
import { Server as HttpServer } from 'http';
import winston from 'winston';

winston.configure({
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.timestamp(),
        winston.format.printf(({ timestamp, level, message }) => {
          return `[${timestamp}] ${level}: ${message}`;
        })
      )
    })
  ]
});

export class SocketService {
  private static instance: SocketService;
  private io: Server | null = null;

  private constructor() {}

  public static getInstance(): SocketService {
    if (!SocketService.instance) {
      SocketService.instance = new SocketService();
    }
    return SocketService.instance;
  }

  public init(server: HttpServer) {
     this.io = new Server(server, {
      cors: {
        origin: '*', // Allow all for now, restrict in production
        methods: ['GET', 'POST'],
      },
      transports: ['websocket', 'polling']
    });

    this.io.on('connection', (socket) => {
      const tenantId = socket.handshake.query.tenantId as string;
  
      if (tenantId) {
        socket.join(tenantId);
        winston.info(`✅ Socket ${socket.id} forced into room: ${tenantId}`);
      } else {
        winston.warn(`⚠️ Socket ${socket.id} connected without a tenantId!`);
      }
      winston.info(`Client connected: ${socket.id}`);

      socket.on('join_tenant', (tenantId: string) => {
        socket.join(tenantId);
        winston.info(`Client ${socket.id} joined tenant room: ${tenantId}`);
      });

      socket.on('disconnect', () => {
        winston.info(`Client disconnected: ${socket.id}`);
      });
    });

    return this.io;
  }

  public emitToTenant(tenantId: string, event: string, data: any) {
    if (this.io) {
      this.io.to(tenantId).emit(event, data);
    }
  }

  public emitToAll(event: string, data: any) {
    if (this.io) {
      this.io.emit(event, data);
    }
  }
}


export const socketService = SocketService.getInstance();
