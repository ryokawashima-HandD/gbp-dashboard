/**
 * GitHub Pages 公開用ディレクトリ（_site/）をクリーン構築するスクリプト
 * テスト・検証スクリプト・設定ファイル等は公開成果物に含めません。
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, '_site');
const PUBLISH_TARGETS = ['index.html', 'styles', 'src', 'data'];

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

for (const target of PUBLISH_TARGETS) {
  const srcPath = path.join(ROOT, target);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`公開対象が見つかりません: ${target}`);
  }
  const destPath = path.join(OUT_DIR, target);
  fs.cpSync(srcPath, destPath, { recursive: true });
}

// GitHub Pages で Jekyll 処理を無効化
fs.writeFileSync(path.join(OUT_DIR, '.nojekyll'), '', 'utf8');
console.log('✅ _site/ の構築が完了しました:', PUBLISH_TARGETS.join(', '));
