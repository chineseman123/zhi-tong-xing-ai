import { Router } from 'express';
import { searchMajors, industries, catalogMeta } from '../services/catalog.js';

const router = Router();

router.get('/meta', (_req, res) => {
  res.json(catalogMeta());
});

router.get('/majors', (req, res) => {
  res.json({ items: searchMajors(req.query.q, Number(req.query.limit) || 12) });
});

router.get('/industries', (_req, res) => {
  res.json({ items: industries });
});

export default router;
