import { Router } from 'express';
import { getCategoryList } from '../services/scraper.js';

const router = Router();

router.get('/:categoryId', async (req, res) => {
  try {
    const { categoryId } = req.params;
    const page = parseInt(req.query.page as string) || 1;
    const data = await getCategoryList(categoryId, page);
    res.json({ code: 0, data });
  } catch (err: any) {
    res.json({ code: -1, message: err.message, data: null });
  }
});

export default router;
