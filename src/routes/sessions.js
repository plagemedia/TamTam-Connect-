const express = require('express');
const service = require('../session-service');
const ticketsService = require('../tickets-service');

const router = express.Router();

router.get('/', (req, res) => {
  ticketsService.expireStale();
  const sessions = service.listSessions({
    status: req.query.status,
    limit: req.query.limit,
  });
  res.json({ sessions });
});

router.get('/:id/status', async (req, res) => {
  const result = await service.getStatus(Number(req.params.id));
  if (!result) return res.status(404).json({ error: 'not_found' });
  res.json(result);
});

router.post('/:id/end', async (req, res) => {
  const result = await service.endSession(Number(req.params.id));
  if (!result) return res.status(404).json({ error: 'not_found' });
  if (result.alreadyEnded) return res.status(400).json({ error: 'session_not_active' });
  res.json(result);
});

module.exports = router;
