import { Router } from 'express';
import { getDetail } from '../services/scraper.js';

const router = Router();

router.get('/:animeId', async (req, res) => {
  try {
    const { animeId } = req.params;
    const data = await getDetail(animeId);

    if (!data) {
      res.json({ code: -1, message: '未找到该视频', data: null });
      return;
    }

    res.json({ code: 0, data });
  } catch (err: any) {
    res.json({ code: -1, message: err.message, data: null });
  }
});

export default router;
