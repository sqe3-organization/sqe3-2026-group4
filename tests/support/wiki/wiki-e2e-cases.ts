import { describe, expect } from 'vitest';
import { WikiPageSchema } from '@/domains/wiki/wiki.schema.ts';
import {
  expectWikiAttachmentContract,
  expectWikiContract,
} from '@tests/support/wiki/wiki-contract.ts';
import { expectError, expectJson, test } from '@tests/support/wiki/wiki.ts';

export function registerWikiE2E(): void {
  describe('E2E', { tags: ['e2e'] }, () => {
    test('TC_WIKI_E2E_005: Retrieve the original page by revision SHA', async ({
      wiki,
    }) => {
      const page = await wiki.createPage();
      await wiki.withRepository(async (repository) => {
        const revision = await repository.pageRevision(page.slug);
        expect(revision).toMatch(/^[a-f0-9]{40}$/);

        wiki.expectPage(
          await wiki.update(page.slug, { content: wiki.updatedContent }),
          page,
          wiki.updatedContent,
        );
        await wiki.expectSaved(page, wiki.updatedContent);
        wiki.expectPage(
          await wiki.request('GET', wiki.pageUrl(page.slug), {
            searchParams: { version: revision },
          }),
          page,
        );
      });
    });

    test('TC_WIKI_E2E_006: Upload and read an attachment on an isolated branch', async ({
      wiki,
    }) => {
      const branch = wiki.title;
      const filename = 'proof.txt';
      const content = `Wiki attachment fixture: ${branch}\n`;

      await wiki.createPage();
      await wiki.withRepository(async (repository) => {
        await repository.withBranch(branch, async () => {
          const response = await wiki.uploadAttachment(
            branch,
            filename,
            content,
          );
          expectJson(response, 201);
          expectWikiAttachmentContract(response.body);
          const attachment = response.body as { file_path: string };
          expect(response.body).toMatchObject({
            file_name: filename,
            branch,
          });
          expect(attachment.file_path).toMatch(
            /^uploads\/[a-f0-9]+\/proof\.txt$/,
          );

          expect(await repository.readFile(branch, attachment.file_path)).toBe(
            content,
          );
        });
      });
    });

    test('TC_WIKI_E2E_007: Preserve independent pages under concurrent writes', async ({
      wiki,
    }) => {
      const firstTitle = `${wiki.title}-first`;
      const secondTitle = `${wiki.title}-second`;
      const firstContent = 'First concurrent guide';
      const secondContent = 'Second concurrent guide';
      const [firstResult, secondResult] = await Promise.allSettled([
        wiki.create({ title: firstTitle, content: firstContent }),
        wiki.create({ title: secondTitle, content: secondContent }),
      ]);

      const pages = [];
      for (const [result, title, content] of [
        [firstResult, firstTitle, firstContent],
        [secondResult, secondTitle, secondContent],
      ] as const) {
        if (result.status === 'rejected') throw result.reason;
        const response = result.value;
        if (response.statusCode === 201) {
          const page = wiki.createdPage(response, title, content);
          await wiki.expectSaved(page, content);
          pages.push({ page, content });
        } else {
          expectError(response, 400);
          expect(response.body).toMatchObject({
            message: {
              base: expect.arrayContaining([
                expect.stringContaining(
                  'reference does not point to expected object',
                ),
              ]),
            },
          });
          await wiki.expectAbsent(title);
        }
      }

      const [first, second] = pages;
      if (!first) throw new Error('Both concurrent Wiki writes were rejected.');
      await wiki.deletePage(first.page);
      if (second) {
        await wiki.expectSaved(second.page, second.content);
        await wiki.deletePage(second.page);
      }
    });

    test('TC_WIKI_E2E_001: Maintain a guide throughout its lifecycle', async ({
      wiki,
    }) => {
      const page = wiki.createdPage(await wiki.create());
      await wiki.expectSaved(page);
      const updated = await wiki.request('PUT', wiki.pageUrl(page.slug), {
        json: { content: wiki.updatedContent },
      });
      wiki.expectPage(updated, page, wiki.updatedContent);
      await wiki.expectSaved(page, wiki.updatedContent);
      expect(
        (await wiki.list(true)).find((item) => item.slug === page.slug),
      ).toMatchObject({
        ...page,
        content: wiki.updatedContent,
      });
      await wiki.deletePage(page);
      expect((await wiki.list()).some((item) => item.slug === page.slug)).toBe(
        false,
      );
    });

    test('TC_WIKI_E2E_003: Rename a guide and retrieve it by the new slug', async ({
      wiki,
      expect,
    }) => {
      const page = await wiki.createPage();
      const slug = `${wiki.title}-renamed`;
      await wiki.expectAbsent(slug);
      const renamed = wiki.expectPage(
        await wiki.update(page.slug, { title: slug }),
        {
          ...page,
          slug,
          title: slug.replace(/-/g, ' '),
        },
      );

      await wiki.expectSaved(renamed);
      const pages = await wiki.list(false);
      expect
        .soft(
          pages.some((item) => item.slug === slug),
          'New slug is listed',
        )
        .toBe(true);
      expect
        .soft(
          pages.some((item) => item.slug === page.slug),
          'Old slug is absent from the list',
        )
        .toBe(false);
      await wiki.deletePage(renamed);
    });

    test('TC_WIKI_E2E_004: Change a guide from Markdown to AsciiDoc', async ({
      wiki,
    }) => {
      const page = await wiki.createPage();
      const content = '= Release guide\n\n. Build the release\n. Publish notes';
      const converted = wiki.expectPage(
        await wiki.update(page.slug, { format: 'asciidoc', content }),
        { ...page, format: 'asciidoc' },
        content,
      );

      await wiki.expectSaved(converted, content);
      const rendered = await wiki.request('GET', wiki.pageUrl(converted.slug), {
        searchParams: { render_html: true },
      });
      expectJson(rendered, 200);
      expectWikiContract(rendered.body);
      const renderedPage = WikiPageSchema.parse(rendered.body);
      expect(renderedPage).toMatchObject({
        slug: converted.slug,
        format: 'asciidoc',
      });
      expect(renderedPage.content).toMatch(/<li>[\s\S]*?Build the release/);
      await wiki.deletePage(converted);
    });

    test('TC_WIKI_E2E_002: Protect a guide with a read-only API token', async ({
      wiki,
    }) => {
      wiki.requireReader();
      const page = await wiki.createPage();
      wiki.expectPage(
        await wiki.request('GET', wiki.pageUrl(page.slug), {
          access: 'reader',
        }),
        page,
      );
      const updated = await wiki.request('PUT', wiki.pageUrl(page.slug), {
        access: 'reader',
        json: { content: 'Reader change' },
      });
      expectError(updated, 403);
      await wiki.expectSaved(page);
      expectError(
        await wiki.request('DELETE', wiki.pageUrl(page.slug), {
          access: 'reader',
        }),
        403,
      );
      await wiki.expectSaved(page);
    });
  });
}
