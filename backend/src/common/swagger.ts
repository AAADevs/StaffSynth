import swaggerJsdoc from 'swagger-jsdoc';

const options: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Staff Synth API',
      version: '1.0.0',
      description: 'SaaS API for Attendance and Payroll management with ZKTeco integration',
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
        },
      },
    },
    security: [
      {
        bearerAuth: [],
      },
    ],
  },
  apis: ['./modules/**/*.ts', './app.ts'], // files containing annotations
};

export const specs = swaggerJsdoc(options);
