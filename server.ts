import express, { Request, Response } from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  createFolder,
  deleteHistoryRecord,
  getDb,
  listHistory,
  loadSettings,
  renameFolder,
  saveHistoryRecord,
  saveSettings,
  updateHistoryRecord,
} from './server/db';
import { MathEngineError, normalizeMathInput, toLatexSafe, toMathDisplay } from './src/math_engine/normalizer';
import { buildGraphForExpression, detectProblemInfo, solveProblem } from './src/math_engine/solver';
import { detectUnitExpression } from './src/math_engine/units';

const PORT = 3000;

async function startServer(): Promise<void> {
  getDb();
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/statics', express.static(path.resolve(process.cwd(), 'statics')));
  app.use('/static', express.static(path.resolve(process.cwd(), 'static')));

  const handleError = (res: Response, err: unknown) => {
    if (err instanceof MathEngineError) {
      res.status(err.statusCode).json({
        success: false,
        error: err.message,
        code: err.code,
        warnings: err.warnings,
      });
      return;
    }
    const msg = err instanceof Error ? err.message : 'Unexpected server error';
    res.status(400).json({ success: false, error: msg, code: 'BAD_REQUEST' });
  };

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      success: true,
      app: 'MAC TENSOR',
      version: '2.1.0',
      runtime: 'Node Express + Nerdamer + MathJS + SQLite',
      status: 'ready',
    });
  });

  app.post('/api/parse', (req: Request, res: Response) => {
    try {
      const expr = String(req.body?.expression ?? req.body?.input ?? '');
      const cfg = loadSettings();
      if (detectUnitExpression(expr)) {
        const info = detectProblemInfo(expr);
        const cleanDisp = toMathDisplay(expr.replace(/\[([^\]]+)\]/g, '$1'));
        res.json({
          success: true,
          original_expression: expr.trim(),
          normalized_expression: expr.trim(),
          parsed_expression: expr.trim(),
          display_expression: cleanDisp,
          latex_expression: toLatexSafe(cleanDisp),
          problem_type: info.problemType,
          problem_type_label: info.problemTypeLabel,
          available_operations: info.operations,
        });
        return;
      }
      const norm = normalizeMathInput(expr, {
        maxLen: cfg.maxExpressionLength,
        implicitMult: cfg.implicitMultiplication,
      });
      const info = detectProblemInfo(norm);
      res.json({
        success: true,
        original_expression: expr.trim(),
        normalized_expression: norm,
        parsed_expression: norm,
        display_expression: toMathDisplay(norm),
        latex_expression: toLatexSafe(norm),
        problem_type: info.problemType,
        problem_type_label: info.problemTypeLabel,
        available_operations: info.operations,
      });
    } catch (err) {
      handleError(res, err);
    }
  });

  const executeSolve = (req: Request, res: Response, forcedOp?: string) => {
    try {
      const body = req.body || {};
      const expr = String(
        Array.isArray(body.equations) && !body.expression
          ? body.equations.join('; ')
          : body.expression ?? body.input ?? ''
      );
      const op = String(body.operation || forcedOp || 'auto');
      const includeGraph = body.include_graph !== false;
      const saveHist = body.save_history !== false;
      const folderName = String(body.folder_name || 'General');
      const structuredJson = typeof body.structured_json === 'string' ? body.structured_json : null;
      const unitMode = body.unit_mode === 'custom' ? 'custom' : 'auto';
      const targetUnit = typeof body.target_unit === 'string' ? body.target_unit : undefined;
      const cfg = loadSettings();

      const result = solveProblem(expr, op, cfg, {
        includeGraph,
        xMin: Number.isFinite(Number(body.x_min)) ? Number(body.x_min) : -10,
        xMax: Number.isFinite(Number(body.x_max)) ? Number(body.x_max) : 10,
        unitMode,
        targetUnit,
      });

      if (saveHist) {
        result.history_record = saveHistoryRecord({
          workspace: String(body.workspace || 'Algebra Session 01'),
          subject: String(body.subject || 'Algebra'),
          original_expression: result.original_expression,
          parsed_expression: result.parsed_expression,
          display_expression: result.display_expression,
          latex_expression: result.latex_expression,
          structured_json: structuredJson,
          problem_type: result.problem_type,
          operation: result.selected_operation,
          final_answer: result.final_answer,
          final_display: result.final_display,
          final_latex: result.final_latex,
          steps: result.steps,
          concepts: result.concepts,
          warnings: result.warnings,
          graph: result.graph,
          folder_name: folderName,
        });
      }
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  };

  app.post('/api/solve', (req, res) => executeSolve(req, res));
  app.post('/api/simplify', (req, res) => executeSolve(req, res, 'simplify'));
  app.post('/api/factor', (req, res) => executeSolve(req, res, 'factor'));
  app.post('/api/expand', (req, res) => executeSolve(req, res, 'expand'));
  app.post('/api/solve-equation', (req, res) => executeSolve(req, res, 'solve'));
  app.post('/api/solve-inequality', (req, res) => executeSolve(req, res, 'auto'));
  app.post('/api/solve-system', (req, res) => executeSolve(req, res, req.body?.method || 'auto'));
  app.post('/api/solve-polynomial', (req, res) => executeSolve(req, res, 'factor'));
  app.post('/api/solve-fraction', (req, res) => executeSolve(req, res, 'apart'));
  app.post('/api/solve-function', (req, res) => executeSolve(req, res, req.body?.operation || 'domain_range'));
  app.post('/api/derivative', (req, res) => {
    const ord = Number(req.body?.order || 1);
    executeSolve(req, res, ord === 2 ? 'derivative2' : ord === 3 ? 'derivative3' : 'derivative');
  });
  app.post('/api/integral', (req, res) => executeSolve(req, res, 'integral'));

  app.post('/api/graph', (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const expr = String(body.expression ?? body.input ?? '');
      const xMin = Number(body.x_min ?? -10);
      const xMax = Number(body.x_max ?? 10);
      const numPoints = Number(body.num_points ?? 450);
      if (!Number.isFinite(xMin) || !Number.isFinite(xMax) || xMin >= xMax) {
        throw new MathEngineError('x_min and x_max must be finite with x_min < x_max.', 'INVALID_RANGE');
      }
      const cfg = loadSettings();
      const graph = buildGraphForExpression(expr, xMin, xMax, numPoints, cfg);
      res.json({ success: true, graph });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/history', (req: Request, res: Response) => {
    try {
      const data = listHistory({
        search: String(req.query.q || ''),
        favoriteOnly: ['1', 'true', 'yes'].includes(String(req.query.favorite || '').toLowerCase()),
        folderName: String(req.query.folder || ''),
        limit: Number(req.query.limit || 100),
      });
      res.json({ success: true, ...data });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/history', (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      if (body.id && Object.keys(body).length <= 4 && ('favorite' in body || 'folder_name' in body)) {
        const updated = updateHistoryRecord(String(body.id), {
          favorite: body.favorite,
          folder_name: body.folder_name,
        });
        if (!updated) {
          res.status(404).json({ success: false, error: 'History record not found.' });
          return;
        }
        res.json({ success: true, item: updated });
        return;
      }
      const item = saveHistoryRecord(body);
      res.json({ success: true, item });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/history', (req: Request, res: Response) => {
    try {
      const id = (req.query.id as string) || req.body?.id;
      const clearAll = ['1', 'true', 'yes'].includes(String(req.query.all || '').toLowerCase()) || Boolean(req.body?.all);
      const result = deleteHistoryRecord(id ? String(id) : undefined, clearAll);
      res.json({ success: true, ...result });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/folders', (req: Request, res: Response) => {
    try {
      const folders = createFolder(String(req.body?.name || ''));
      res.json({ success: true, folders });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/folders', (req: Request, res: Response) => {
    try {
      const folders = renameFolder(String(req.body?.oldName || ''), String(req.body?.newName || ''));
      res.json({ success: true, folders });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/settings', (_req: Request, res: Response) => {
    res.json({ success: true, settings: loadSettings() });
  });

  app.post('/api/settings', (req: Request, res: Response) => {
    try {
      const settings = saveSettings(req.body || {});
      res.json({ success: true, settings });
    } catch (err) {
      handleError(res, err);
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`MAC TENSOR server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start MAC TENSOR server:', err);
  process.exit(1);
});
