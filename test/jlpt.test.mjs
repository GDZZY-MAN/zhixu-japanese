import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {LEVELS,emptyState,eligibleWords,migrateState,gradeWord} from '../dist/lib/scheduler.js';
import {createBackup,validateBackup} from '../dist/lib/backup.js';
const words=JSON.parse(fs.readFileSync(new URL('../dist/data/words.json',import.meta.url),'utf8'));
const coverage=JSON.parse(fs.readFileSync(new URL('../tools/jlpt/coverage.json',import.meta.url),'utf8'));
test('real JLPT corpus has all five levels, bilingual content and accountable classification',()=>{
 assert.equal(words.length,coverage.total);
 assert.equal(new Set(words.map(w=>w.id)).size,words.length);
 for(const level of LEVELS) assert.equal(eligibleWords(words,level).length,coverage.counts[level]);
 for(const word of words){assert.ok(LEVELS.includes(word.jlpt));assert.ok(word.levels.length);assert.ok(word.source.jmdictId);assert.ok(word.meanings.length&&word.example.ja&&word.example.zh);}
});
test('migration retains legacy progress/favorites/mistakes without equating CJT and JLPT grades',()=>{
 const state=emptyState(1700000000000);gradeWord(state,'cjt-old','remember',1700000000000);state.settings.exam='cjt6';state.favorites=['cjt-old'];state.session={exam:'cjt6',ids:['cjt-old'],cursor:0,revealed:false,startedAt:1700000000000};
 const oldBackup=createBackup(state,'legacy');oldBackup.app='kotoba-cjt';
 const restored=validateBackup(oldBackup).state;
 assert.equal(restored.settings.exam,'n5');assert.equal(restored.session,null);assert.deepEqual(restored.progress,state.progress);assert.deepEqual(restored.favorites,state.favorites);
 assert.equal(migrateState(restored).settings.exam,'n5');
});
