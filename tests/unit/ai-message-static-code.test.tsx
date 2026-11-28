import { expect, test } from "bun:test";
import React, { type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ArticleCodingProvider, ArticleMarkdownScope } from "@/components/coding/article-coding";
import { AiMessageRenderer } from "@/components/course/ai-message-renderer";

function renderInArticle(children: ReactNode) {
  return renderToStaticMarkup(
    <ArticleCodingProvider value={{ courseId: "course", articleId: "article", articleVersion: 1, enabled: true }}>
      <ArticleMarkdownScope id={JSON.stringify(["section", "source-block"])}>
        {children}
      </ArticleMarkdownScope>
    </ArticleCodingProvider>,
  );
}

test("inline answers keep distinct Python snippets inside an active article source scope", () => {
  const html = renderInArticle(<>
    <AiMessageRenderer content={"First answer.\n\n```python\nprint(2)\n```"} />
    <AiMessageRenderer content={"Second answer.\n\n```python\nprint(3)\n```"} />
  </>);

  expect(html).toContain("<code>print(2)</code>");
  expect(html).toContain("<code>print(3)</code>");
  expect(html).not.toContain("main.py");
});

test.each([
  ["```python\nprint(", "print("],
  ["```python\nprint(4)", "print(4)"],
  ["```python\nprint(4)\n```", "print(4)"],
])("renders the current streamed Python text as static code: %s", (content, expected) => {
  const html = renderInArticle(<AiMessageRenderer content={content} />);
  expect(html).toContain(`<code>${expected}</code>`);
});

test("AI UI Markdown keeps Python static inside an active article source scope", () => {
  const html = renderInArticle(<AiMessageRenderer content="Explanation." uiSpec={{
    version: 1,
    blocks: [{ id: "example", type: "markdown", content: "```py\nprint(5)\n```" }],
  }} />);

  expect(html).toContain("data-assessment-block-id=\"example\"");
  expect(html).toContain("<code>print(5)</code>");
  expect(html).not.toContain("main.py");
});
