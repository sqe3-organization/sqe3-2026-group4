import { describe } from 'vitest';
import { WikiPageContentListSchema } from '@/domains/wiki/wiki.schema.ts';
import { expectWikiContract } from '@tests/support/wiki/wiki-contract.ts';
import { expectJson, test } from '@tests/support/wiki/wiki.ts';

describe(
  'GitLab REST API v4 — Wiki smoke',
  { tags: ['wiki', 'smoke', 'regression'] },
  () => {
    test(
      'TC_WIKI_GET_005: List a wiki without pages',
      { tags: ['boundary'] },
      async ({ wiki, expect }) => {
        const response = await wiki.request('GET', wiki.emptyRoot(), {
          searchParams: { with_content: true, per_page: 100, page: 1 },
        });

        expectJson(response, 200);
        expectWikiContract(response.body, { list: true });
        const pages = WikiPageContentListSchema.parse(response.body);
        expect(pages.map(({ slug }) => slug)).toEqual([]);
      },
    );

    test('TC_WIKI_GET_006: List page summaries without content', async ({
      wiki,
    }) => {
      await wiki.list(false);
    });
  },
);
