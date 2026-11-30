import { Router } from 'express';
import { searchVideos } from '../services/scraper.js';

const router = Router();

router.get('/', async (req, res) => {
  try {
    const keyword = (req.query.keyword as string) || '';
    const page = parseInt(req.query.page as string) || 1;

    if (!keyword.trim()) {
      res.json({ code: -1, message: '请输入搜索关键词', data: { list: [], totalPage: 0 } });
      return;
    }

    const data = await searchVideos(keyword, page);
    res.json({ code: 0, data });
  } catch (err: any) {
    res.json({ code: -1, message: err.message, data: null });
  }
});

export default router;
