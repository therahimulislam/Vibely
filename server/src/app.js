// server/src/app.js
// Express application setup

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const { apiLimiter } = require('./middleware/rateLimiter');
const { corsOrigin } = require('./config/cors');

// Import routes
const authRoutes = require('./routes/authRoutes');
const userRoutes = require('./routes/userRoutes');
const chatRoutes = require('./routes/chatRoutes');
const messageRoutes = require('./routes/messageRoutes');
const statusRoutes = require('./routes/statusRoutes');
const bookmarkRoutes = require('./routes/bookmarkRoutes');
const reminderRoutes = require('./routes/reminderRoutes');

const app = express();

const parseTrustProxy = (value) => {
    if (value === undefined) return false;
    if (value === 'true') return 1;
    if (value === 'false') return false;
    const numeric = Number(value);
    return Number.isNaN(numeric) ? value : numeric;
};

// Trust proxy only when explicitly configured; otherwise X-Forwarded-* headers can be spoofed.
app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY));

// ─── Security Middleware ────────────────────────────
app.use(helmet());
app.use(cors({
    origin: corsOrigin,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Vibely-History'],
}));

// ─── Performance Middleware ─────────────────────────
app.use(compression());
// Large encrypted uploads are parsed only after authentication and rate limiting.
const json = express.json({limit:'10mb'});
app.use((req,res,next) => req.method === 'POST' &&
    /^\/api\/(security\/letters|planning)\/[a-f0-9]{24}\/?$/i.test(req.path) ? next() : json(req,res,next));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ─── Logging ────────────────────────────────────────
if (process.env.NODE_ENV === 'development') {
    app.use(morgan('dev'));
}

app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
});

// ─── Health Check ───────────────────────────────────
app.get('/api/ready', async (req, res) => {
    try {
        if (app.get('ready') === false) throw Error();
        const connection = require('mongoose').connection;
        if (connection.readyState !== 1) throw Error();
        await connection.db.command({ping:1},{maxTimeMS:1500});
        res.json({ready:true});
    } catch { res.status(503).json({ready:false}); }
});
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Probes must still work when the shared rate-limit store is unavailable.
app.use('/api', apiLimiter);

// ─── API Routes ─────────────────────────────────────
app.use('/api/auth', authRoutes);
app.use('/api/security', require('./routes/securityRoutes'));
app.use('/api/users', userRoutes);
app.use('/api/chats', chatRoutes);
app.use('/api/planning', require('./routes/planningRoutes'));
app.use('/api/messages', messageRoutes);
app.use('/api/status', statusRoutes);
app.use('/api/bookmarks', bookmarkRoutes);
app.use('/api/reminders', reminderRoutes);

app.get('/', (req, res) => {
    res.json({
        message: 'Vibely backend is running.',
        health: '/api/health',
    });
});

// ─── 404 Handler ────────────────────────────────────
app.use((req, res) => {
    res.status(404).json({ error: 'Route not found' });
});

// ─── Error Handler ──────────────────────────────────
app.use((err, req, res, next) => {
    if (process.env.NODE_ENV === 'production') console.error('Request failed', err.name, err.statusCode || 500);
    else console.error('Server error:', err);
    if (err.name === 'MulterError') {
        return res.status(400).json({ error: err.message });
    }
    if (err.message?.includes('not allowed by CORS')) {
        return res.status(403).json({ error: err.message });
    }
    if (err.message === 'Unsupported file type') {
        return res.status(400).json({ error: err.message });
    }
    res.status(err.statusCode || 500).json({
        error: process.env.NODE_ENV === 'production'
            ? 'Internal server error'
            : err.message,
    });
});

module.exports = app;
