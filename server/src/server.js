// server/src/server.js
// Main entry point - HTTP server + Socket.io

require('dotenv').config();

const http = require('http');
const { Server } = require('socket.io');
const app = require('./app');
const connectDB = require('./config/db');
const { configureCluster, validateDeployment } = require('./services/infrastructure');
const { startPush } = require('./services/push');
const { configureCloudinary } = require('./config/cloudinary');
const { initializeSocket } = require('./sockets');
const { initCronJobs } = require('./services/cronService');
const { corsOrigin, allowedOrigins, isAllowedOrigin } = require('./config/cors');

const PORT = process.env.PORT || 5000;

// Create HTTP server
const server = http.createServer(app);

// Initialize Socket.io
const io = new Server(server, {
    cors: {
        origin: corsOrigin,
        methods: ['GET', 'POST'],
        credentials: true,
    },
    allowRequest: (req, done) => done(null, isAllowedOrigin(req.headers.origin)),
    maxHttpBufferSize: 256 * 1024,
    pingTimeout: 20000,
    pingInterval: 25000,
});
app.set('io', io);

// Startup sequence
const startServer = async () => {
    try {
        validateDeployment();
        // Connect to MongoDB
        await connectDB();

        await configureCluster(io);
        await require('./models/Call').init();

        // Configure Cloudinary
        configureCloudinary();

        // Initialize Socket.io handlers
        initializeSocket(io);
        if (process.env.RUN_WORKERS !== '0') {
            initCronJobs(io);
            startPush();
        }
        app.set('ready', true);
        const stop = async () => {
            if (io.closing) return;
            io.closing = true;
            app.set('ready',false);
            await io.close();
            await require('mongoose').disconnect();
            process.exit(0);
        };
        process.once('SIGTERM',stop);
        process.once('SIGINT',stop);

        // Start server
        server.listen(PORT, () => {
            console.log(`\n🚀 Vibely server running on port ${PORT}`);
            console.log(`📡 API: http://localhost:${PORT}/api`);
            console.log(`🔌 WebSocket: ws://localhost:${PORT}`);
            console.log(`🏥 Health: http://localhost:${PORT}/api/health\n`);
            console.log(`🌐 Allowed origins: ${allowedOrigins.join(', ')}`);
        });
    } catch (error) {
        console.error('Failed to start server:', error);
        process.exit(1);
    }
};

startServer();
