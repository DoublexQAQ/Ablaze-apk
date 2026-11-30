import { Router } from 'express';
import { getHomeData } from '../services/scraper.js';

const router = Router();

router.get('/', async (_req, res) => {
  try {
    const data = await getHomeData();
    res.json({ code: 0, data });
  } catch (err: any) {
    res.json({ code: -1, message: err.message, data: null });
  }
});

export default router;
