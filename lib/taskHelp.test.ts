import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { aiChatUrl, aiQuestion, taskWhy, youTubeSearchUrl } from './taskHelp';

const bike = { year: 2023, make: 'Husqvarna', model: 'Norden 901' };

describe('taskWhy', () => {
  it('explains common jobs, most specific first', () => {
    assert.match(taskWhy('Check tightness of safety-relevant screws and nuts')!, /Vibration loosens bolts/);
    assert.match(taskWhy('Check radiator fan function')!, /fan keeps the engine cool/);
    assert.match(taskWhy('Replace brake fluid')!, /soaks up water/);
    assert.match(taskWhy('Change fork oil')!, /front end/);
    assert.match(taskWhy('Check engine oil level')!, /Running low/);
    assert.match(taskWhy('Replace engine oil and filter')!, /breaks down/);
    assert.match(taskWhy('Check fuel hoses for leaks')!, /fire risk/);
  });

  it('says nothing when it has nothing useful', () => {
    assert.equal(taskWhy('Wash the bike'), null);
  });
});

describe('help links', () => {
  it('searches YouTube for the exact bike and job', () => {
    assert.equal(
      youTubeSearchUrl(bike, 'Check radiator fan function'),
      'https://www.youtube.com/results?search_query=2023%20Husqvarna%20Norden%20901%20Check%20radiator%20fan%20function'
    );
  });

  it('asks the AI about the bike and job, with the manual when there is one', () => {
    const question = aiQuestion(bike, 'Check valve clearance', 'https://example.com/manual.pdf');
    assert.match(question, /^How do I do this maintenance job on my 2023 Husqvarna Norden 901: "Check valve clearance"\?/);
    assert.match(question, /manual is here: https:\/\/example\.com\/manual\.pdf/);
    assert.match(question, /leave to a shop/);
    assert.doesNotMatch(aiQuestion(bike, 'Check horn', null), /manual/);
  });

  it('opens each chat with the question typed in', () => {
    assert.equal(aiChatUrl('chatgpt', 'a b?'), 'https://chatgpt.com/?q=a%20b%3F');
    assert.equal(aiChatUrl('claude', 'a b?'), 'https://claude.ai/new?q=a%20b%3F');
  });
});
