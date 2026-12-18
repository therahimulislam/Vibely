const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const { planning } = require('../services/planning');

async function handle(req, res, next) {
    try {
        res.json(await planning(req.params.id, req.user, req.method === 'GET' ? null : req.body, req.app.get('io')));
    } catch (err) {
        if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
        next(err);
    }
}
router.use(authenticate);
router.get('/:id', handle);
router.post('/:id', handle);
module.exports = router;
