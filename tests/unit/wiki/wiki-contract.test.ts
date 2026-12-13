import { describe, expect, it } from 'vitest';
import { expectWikiContract } from '@tests/support/wiki/wiki-contract.ts';

const summary = { title: 'Guide', slug: 'guide', format: 'markdown' };

describe('Wiki OpenAPI response validation', () => {
  it('accepts page summaries but requires content for full pages', () => {
    expectWikiContract([summary], { list: true, withContent: false });
    expect(() => expectWikiContract([summary], { list: true })).toThrow(
      'content',
    );
    expectWikiContract({ ...summary, content: 'Release guide' });
  });

  it('rejects an incorrect upstream metadata type', () => {
    expect(() =>
      expectWikiContract({ ...summary, content: '', wiki_page_meta_id: '123' }),
    ).toThrow('wiki_page_meta_id');
  });
});
