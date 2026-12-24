import test from 'node:test';
import assert from 'node:assert/strict';
import {safeMaterial} from '../v2/materials.js';
test('教材只接受直接檔案、資料夾與影片',()=>{
 for(const path of ['youtu.be/redirect?q=bad','www.youtube.com/redirect?q=bad','drive.google.com/file/d/id/../../redirect','docs.google.com/file/d/test','drive.google.com.evil.example/file/d/test','x@drive.google.com/file/d/test'])assert.equal(safeMaterial('https://'+path),null);
 for(const path of ['docs.google.com/document/d/abc/edit?usp=sharing','drive.google.com/drive/folders/abc?resourcekey=x','drive.google.com/file/d/abc/view'])assert.equal(safeMaterial('https://'+path).url,'https://'+path);
 for(const path of ['youtu.be/abc12345678?si=tracking','www.youtube.com/shorts/abc12345678','www.youtube.com/watch?v=abc12345678'])assert.equal(safeMaterial('https://'+path).url,'https://www.youtube.com/watch?v=abc12345678');
});
