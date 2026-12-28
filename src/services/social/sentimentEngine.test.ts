import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { analyzeSocialPulse } from './sentimentEngine';
import type { SocialPulsePayload } from '../../types/social';

function makePayload(title: string, symbol = 'TEST', name = 'Test Token'): SocialPulsePayload {
  return {
    chain: 'base',
    address: '0x0000000000000000000000000000000000000001',
    symbol,
    name,
    coingeckoId: null,
    categories: [],
    officialLinks: {
      website: null,
      twitter: null,
      telegram: null,
      discord: null,
      github: null,
      reddit: null,
      coingeckoUrl: null,
    },
    coingeckoSentiment: {
      votesUpPercent: null,
      votesDownPercent: null,
      watchlistUsers: null,
    },
    communityMetrics: {
      twitterFollowers: null,
      redditSubscribers: null,
      redditAvgPosts48h: null,
      redditAvgComments48h: null,
      telegramUsers: null,
    },
    developerActivity: {
      githubStars: null,
      githubForks: null,
      commits4Weeks: null,
      pullRequestsMerged: null,
      closedIssues: null,
    },
    redditPosts: [],
    news: [{
      id: '1',
      title,
      body: '',
      source: 'Test',
      url: 'https://example.com',
      imageUrl: null,
      publishedAt: Date.now(),
      categories: '',
    }],
    fetchedAt: Date.now(),
  };
}

test('the substring "sec" in "security" does not create a negative sentiment', () => {
  const result = analyzeSocialPulse(makePayload('Security update'));
  assert.equal(result.feed[0].sentiment, 'Neutre');
  assert.equal(result.sentimentLabel, 'Neutre');
});

test('the letters "ai" inside "paid" do not create an AI narrative match', () => {
  const result = analyzeSocialPulse(makePayload('Paid feature update', 'PAID', 'Paid Project'));
  const aiNarrative = result.narratives.find((item) => item.narrative === 'AI');
  assert.equal(aiNarrative?.score, 0);
  assert.equal(result.dominantNarrative, 'Infrastructure / Autre');
});
test('does not turn an empty social feed into neutral 0% sentiment', () => {
  const payload = makePayload('Ignored');
  payload.news = [];
  payload.redditPosts = [];
  const result = analyzeSocialPulse(payload);
  assert.equal(result.sentimentLabel, null);
  assert.equal(result.positivePct, null);
  assert.equal(result.neutralPct, null);
  assert.equal(result.negativePct, null);
});

test('neutral sentiment is the badge when neutral opinions are the majority', () => {
  const payload = makePayload('Neutral baseline');
  payload.news = [
    { ...payload.news[0], id: '1', title: 'Neutral update' },
    { ...payload.news[0], id: '2', title: 'Routine network update' },
    { ...payload.news[0], id: '3', title: 'Major partnership launch' },
    { ...payload.news[0], id: '4', title: 'Protocol exploit warning' },
  ];
  const result = analyzeSocialPulse(payload);
  assert.ok((result.neutralPct ?? 0) > (result.positivePct ?? 0));
  assert.ok((result.neutralPct ?? 0) > (result.negativePct ?? 0));
  assert.equal(result.sentimentLabel, 'Neutre');
});
