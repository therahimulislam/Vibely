const { validatePlan } = require('../services/encryptedContent');
const router = require('express').Router();
const { authenticate } = require('../middleware/auth');
const { planning } = require('../services/planning');

async function handle(req, res, next) {
    try {
        res.json(await planning(req.params.id, req.user, req.method === 'GET' ? null : req.body, req.app.get('io'), validatePlan));
    } catch (err) {
        if (err.statusCode) return res.status(err.statusCode).json({ error: err.message });
        next(err);
    }
}
router.use(authenticate);
router.get('/:id', handle);
router.post('/:id', require('express').json({limit:'16mb'}), handle);
router.get('/:id/fields/:digest', async (req,res,next) => {
    const {linkedPlan,load} = require('../services/cipherParts');
    const {id,digest} = req.params;
    const ref = 'plan:' + digest;
    try {
        if (!/^[a-f0-9]{24}$/.test(id) || !/^[a-f0-9]{64}$/.test(digest) ||
            !await linkedPlan(id,ref,req.userId)) return res.sendStatus(404);
        res.json({value:await load(id,ref)});
    } catch (err) { next(err); }
});
module.exports = router;
