import { describe, expect, it } from "vitest";

import {
  DESCRIPTION_MAX,
  FALLBACK_CLASS,
  fallbackArticle,
  fallbackBody,
  headTags,
  llmsTxt,
  markdownUrl,
  pageUrl,
  redirectPageHtml,
  robotsTxt,
  routeOf,
  SITE_DESCRIPTION,
  SITE_KEYWORDS,
  sitemapXml,
  type SitePage,
  snippet,
} from "#web/domain/seo.ts";

import shell from "../../index.html?raw";

const lecture: SitePage = {
  cover: { note: "Алгебра · Лекция 1", title: "Матрицы" },
  crumbs: [{ name: "Алгебра", route: "algebra" }],
  description: "Конспект лекции 1: матрицы <и> «операции»",
  image: "algebra",
  name: "Алгебра, лекция 1: матрицы",
  pdf: "pdf/algebra_01_sep03_matrices.pdf",
  route: "algebra/01_sep03_matrices",
  source: "notes/algebra/01_sep03_matrices.md",
};
const home: SitePage = {
  crumbs: [],
  description: SITE_DESCRIPTION,
  image: "site",
  name: "Конспекты ПИ ФКН",
  pdf: undefined,
  route: "",
  source: undefined,
};

describe("seo", () => {
  it("gives every page an address with a slash, as Pages serves it", () => {
    expect(pageUrl(routeOf("/"))).toBe("https://hse.nalinor.dev/");
    expect(pageUrl(routeOf("/algebra/theory/"))).toBe("https://hse.nalinor.dev/algebra/theory/");
    expect(pageUrl("")).toBe("https://hse.nalinor.dev/");
    expect(pageUrl("algebra/theory")).toBe("https://hse.nalinor.dev/algebra/theory/");
  });

  it("points the page to its canonical address, its Markdown source and its crumbs", () => {
    const tags = headTags(lecture);
    expect(tags).toContain(
      '<link rel="canonical" href="https://hse.nalinor.dev/algebra/01_sep03_matrices/" />',
    );
    expect(tags).toContain(
      '<link rel="alternate" type="text/markdown" href="https://hse.nalinor.dev/algebra/01_sep03_matrices.md" />',
    );
    const json = /<script type="application\/ld\+json">(?<data>.*)<\/script>/u.exec(tags)?.groups?.[
      "data"
    ];
    expect(JSON.parse(json ?? "{}")).toMatchObject({
      "@type": "BreadcrumbList",
      itemListElement: [
        { item: "https://hse.nalinor.dev/", position: 1 },
        { item: "https://hse.nalinor.dev/algebra/", name: "Алгебра", position: 2 },
        { name: "Алгебра, лекция 1: матрицы", position: 3 },
      ],
    });
    expect(headTags(home)).toContain('"@type":"WebSite"');
  });

  it("shows a route-specific picture in lecture link previews", () => {
    const tags = headTags(lecture);
    expect(tags).toContain(
      '<meta property="og:image" content="https://hse.nalinor.dev/og/algebra/01_sep03_matrices.png" />',
    );
    expect(tags).toContain('<meta property="og:image:alt" content="Алгебра, лекция 1: матрицы" />');
    expect(tags).toContain('<meta name="twitter:card" content="summary_large_image" />');
  });

  it("shows the static images for the home and course pages", () => {
    const course: SitePage = { ...home, image: "algebra", name: "Алгебра", route: "algebra" };
    expect(headTags(course)).toContain(
      '<meta property="og:image" content="https://hse.nalinor.dev/og/algebra.png" />',
    );
    expect(headTags(course)).toContain(
      '<meta property="og:image:alt" content="Алгебра: конспекты лекций ПИ ФКН" />',
    );
    expect(headTags(home)).toContain("https://hse.nalinor.dev/og/site.png");
    expect(headTags(home)).toContain('<meta name="twitter:card" content="summary_large_image" />');
  });

  it("serves document pictures from the preview while keeping production canonical URLs", () => {
    const program: SitePage = {
      ...lecture,
      cover: { note: "Алгебра", title: "План учебной дисциплины" },
      name: "План учебной дисциплины: алгебра",
      route: "algebra/program",
    };
    const tags = headTags(program, "https://hse-preview.nalinor.dev/pr-1/");
    expect(tags).toContain(
      '<meta property="og:image" content="https://hse-preview.nalinor.dev/pr-1/og/algebra/program.png" />',
    );
    expect(tags).toContain(
      '<link rel="canonical" href="https://hse.nalinor.dev/algebra/program/" />',
    );
  });

  it("escapes the text it puts into HTML, also inside JSON-LD", () => {
    expect(fallbackBody(lecture)).toContain("матрицы &lt;и&gt; «операции»");
    const tags = headTags({ ...lecture, name: "</script><b>" });
    // Two JSON-LD scripts (the page, its crumbs): the name closes neither.
    expect(tags.split("</script>")).toHaveLength(3);
    expect(tags).toContain(String.raw`\u003c/script>\u003cb>`);
  });

  it("carries the page text with LaTeX, pictures from data/ and headings under the title", () => {
    const fragment = [
      '<section class="level1"><h1>Контекст</h1>',
      '<p>Пусть <span class="math inline">a_{ij}</span>, см. <a href="../02_sep09_gauss/#x" class="ref">2.7</a>.</p>',
      '<span class="nb-eq"><span\nclass="math display">\\det A = 0</span></span>',
      '<figure><img src="fig/abc.svg" alt="Рис. 1.2"></figure></section>',
    ].join("");
    const article = fallbackArticle(fragment, lecture.route);
    expect(article).toContain("<h2>Контекст</h2>");
    expect(article).toContain('href="../02_sep09_gauss/#x"');
    expect(article).toContain(String.raw`<span class="math inline">\(a_{ij}\)</span>`);
    expect(article).toContain(String.raw`<span class="math display">\[\det A = 0\]</span>`);
    expect(article).toContain(
      '<img loading="lazy" src="../../data/algebra/01_sep03_matrices/fig/abc.svg"',
    );
    const body = fallbackBody(lecture, { article });
    expect(body).toContain(`<article>\n${article}\n</article>`);
    expect(body.match(/<h1>/gu)).toHaveLength(1);
    expect(fallbackBody(lecture)).not.toContain("<article>");
  });

  it("preserves legal clause numbers (including indented <p> and non-<p> children) and converts MathML to LaTeX", () => {
    const fragment = [
      '<section id="sec_1"><h2>Общие положения</h2>',
      '<div id="p_1_1" class="clause" data-number="1.1">\n  <p>Формула <math display="inline"><semantics><mi>x</mi><annotation encoding="application/x-tex">x_1</annotation></semantics></math>.</p></div>',
      '<div id="p_1_2" class="clause" data-number="1.2"><ul><li>Элемент списка</li></ul></div>',
      '<p><math display="block"><semantics><mi>N</mi><annotation encoding="application/x-tex">N = \\sum_i N_i</annotation></semantics></math></p>',
      '<div id="term_pud" class="clause" data-term="ПУД"><p>ПУД — программа.</p></div>',
      "</section>",
    ].join("");
    const article = fallbackArticle(fragment, "legal/pud");
    expect(article).toContain("<p><strong>1.1.</strong> Формула ");
    expect(article).toContain(
      '<div id="p_1_2" class="clause" data-number="1.2"><p><strong>1.2.</strong></p><ul><li>Элемент списка</li></ul></div>',
    );
    expect(article).not.toContain("1.2.</strong> <strong>1.2.");
    expect(article).toContain(String.raw`<span class="math inline">\(x_1\)</span>`);
    expect(article).toContain(String.raw`<span class="math display">\[N = \sum_i N_i\]</span>`);
    expect(article).toContain(
      '<div id="term_pud" class="clause" data-term="ПУД"><p>ПУД — программа.</p></div>',
    );
  });

  it("points clients without scripts to the Markdown of this very page, outside <noscript>", () => {
    const body = fallbackBody(lecture);
    expect(body).not.toContain("noscript");
    expect(body).toContain('href="https://hse.nalinor.dev/algebra/01_sep03_matrices.md"');
    expect(body).toContain('href="https://hse.nalinor.dev/llms.txt"');
    expect(fallbackBody(home)).toContain('href="https://hse.nalinor.dev/llms.txt"');
    expect(fallbackBody(home, { children: [lecture] })).toContain(
      '<a href="https://hse.nalinor.dev/algebra/01_sep03_matrices/">Алгебра, лекция 1: матрицы</a> (<a href="https://hse.nalinor.dev/algebra/01_sep03_matrices.md">Markdown</a>)',
    );
    expect(fallbackBody(home)).not.toContain("Страницы раздела");
    expect(headTags(lecture)).toContain(
      '<link rel="alternate" type="text/plain" href="https://hse.nalinor.dev/llms.txt" title="llms.txt" />',
    );
  });

  it("hides the text fallback from browsers that run scripts", () => {
    expect(fallbackBody(home)).toContain(`<div class="${FALLBACK_CLASS}">`);
    expect(shell).toContain(`html[data-theme] .${FALLBACK_CLASS} {`);
    expect(shell).toContain('<div id="root"></div>');
  });

  describe("navigation links in the page copy", () => {
    const course: SitePage = {
      crumbs: [],
      description: "Курс",
      image: "algebra",
      name: "Алгебра",
      pdf: undefined,
      route: "algebra",
      source: undefined,
    };
    const next: SitePage = { ...lecture, name: "Алгебра, лекция 2", route: "algebra/02_sep09" };
    const previous: SitePage = { ...lecture, name: "Алгебра, лекция 0", route: "algebra/00_sep01" };

    it("links a lecture to the home page, its course and the sitemap", () => {
      const body = fallbackBody(lecture);
      expect(body).toContain('<a href="https://hse.nalinor.dev/">');
      expect(body).toContain('<a href="https://hse.nalinor.dev/algebra/">Алгебра</a>');
      expect(body).toContain('<a href="https://hse.nalinor.dev/sitemap.xml">');
    });

    it("links a course page to the home page and the sitemap", () => {
      const body = fallbackBody(course);
      expect(body).toContain('<a href="https://hse.nalinor.dev/">');
      expect(body).toContain('<a href="https://hse.nalinor.dev/sitemap.xml">');
    });

    it("links the home page to the sitemap, not to itself", () => {
      const body = fallbackBody(home);
      expect(body).toContain('<a href="https://hse.nalinor.dev/sitemap.xml">');
      expect(body).not.toContain('<a href="https://hse.nalinor.dev/">');
    });

    it("keeps the way home on the not-found page", () => {
      expect(fallbackBody(home, { isNotFound: true })).toContain(
        '<a href="https://hse.nalinor.dev/">',
      );
    });

    it("names the previous and the next lecture", () => {
      const body = fallbackBody(lecture, { neighbours: { next, previous } });
      expect(body).toContain(
        'Предыдущая лекция: <a href="https://hse.nalinor.dev/algebra/00_sep01/">Алгебра, лекция 0</a>',
      );
      expect(body).toContain(
        'Следующая лекция: <a href="https://hse.nalinor.dev/algebra/02_sep09/">Алгебра, лекция 2</a>',
      );
    });

    it("omits the missing neighbour at either end of the course", () => {
      const first = fallbackBody(lecture, { neighbours: { next } });
      expect(first).not.toContain("Предыдущая лекция");
      expect(first).toContain("Следующая лекция");
      const last = fallbackBody(lecture, { neighbours: { previous } });
      expect(last).toContain("Предыдущая лекция");
      expect(last).not.toContain("Следующая лекция");
      expect(fallbackBody(lecture)).not.toContain("лекция:");
    });

    it("lists every course on the home page with its Markdown", () => {
      const body = fallbackBody(home, { children: [course] });
      expect(body).toContain(
        '<a href="https://hse.nalinor.dev/algebra/">Алгебра</a> (<a href="https://hse.nalinor.dev/algebra.md">Markdown</a>)',
      );
    });
  });

  it("lists the pages for search engines and LLMs", () => {
    expect(sitemapXml([home, lecture])).toContain(
      "<loc>https://hse.nalinor.dev/algebra/01_sep03_matrices/</loc>",
    );
    expect(robotsTxt()).toContain("Sitemap: https://hse.nalinor.dev/sitemap.xml");
    expect(robotsTxt()).toContain(
      "User-agent: Googlebot\nAllow: /\nDisallow: /*.md$\nDisallow: /llms.txt$",
    );
    expect(robotsTxt()).not.toContain("/index.html$");
    expect(robotsTxt()).toContain("User-agent: *\nAllow: /");
    const redirect = redirectPageHtml("calculus/quiz_o_symbols", {
      basePath: "/pr-65/",
      hashReplace: ["quiz-o-symbols", "quiz_o_symbols"],
    });
    expect(redirect).not.toContain("noindex");
    expect(redirect).toContain(
      '<link rel="canonical" href="https://hse.nalinor.dev/calculus/quiz_o_symbols/" />',
    );
    expect(redirect).toContain(
      '<meta http-equiv="refresh" content="0; url=/pr-65/calculus/quiz_o_symbols/" />',
    );
    expect(redirect).toContain(
      'location.replace("/pr-65/calculus/quiz_o_symbols/" + location.search + location.hash.replaceAll("quiz-o-symbols", "quiz_o_symbols"));',
    );
    const llms = llmsTxt("Конспекты", [{ pages: [lecture], title: "Алгебра" }]);
    expect(llms).toMatch(/^# Конспекты ПИ ФКН\n\n> Конспекты\n/u);
    expect(llms).toContain(
      "## Алгебра\n\n- [Алгебра, лекция 1: матрицы](https://hse.nalinor.dev/algebra/01_sep03_matrices.md)",
    );
    expect(llms).toContain("https://github.com/iamnalinor/hse-lecture-notes");
  });

  it("dates pages from git in the sitemap and structured data, and skips unknown dates", () => {
    const dated = {
      ...lecture,
      created: "2026-09-03T10:00:00+03:00",
      modified: "2026-11-24T17:03:39+00:00",
    };
    expect(sitemapXml([dated])).toContain("<lastmod>2026-11-24T17:03:39+00:00</lastmod>");
    expect(sitemapXml([lecture])).not.toContain("lastmod");
    const tags = headTags(dated);
    expect(tags).toContain('"datePublished":"2026-09-03T10:00:00+03:00"');
    expect(tags).toContain('"dateModified":"2026-11-24T17:03:39+00:00"');
    // Yandex documents the tag with `name`, Open Graph reads `property`: both are emitted.
    expect(tags).toContain(
      '<meta property="article:published_time" content="2026-09-03T10:00:00+03:00" />',
    );
    expect(tags).toContain(
      '<meta name="article:published_time" content="2026-09-03T10:00:00+03:00" />',
    );
    expect(headTags(lecture)).not.toContain("dateModified");
    expect(headTags(lecture)).not.toContain("article:published_time");
  });

  it("names the page's keyword phrases for Yandex when there are any", () => {
    const keywords: SitePage = {
      ...lecture,
      keywords: ["Алгебра", "лекция 1", "матрицы <и> операции"],
    };
    expect(headTags(keywords)).toContain(
      '<meta name="keywords" content="Алгебра, лекция 1, матрицы &lt;и&gt; операции" />',
    );
    expect(headTags({ ...lecture, keywords: [] })).not.toContain("keywords");
    expect(headTags(lecture)).not.toContain("keywords");
    expect(SITE_KEYWORDS).toContain("конспекты лекций");
  });

  it("gives every page and the home page a Markdown address", () => {
    expect(markdownUrl("")).toBe("https://hse.nalinor.dev/index.md");
    expect(markdownUrl("algebra/theory")).toBe("https://hse.nalinor.dev/algebra/theory.md");
  });

  it("keeps descriptions within a search snippet", () => {
    expect(SITE_DESCRIPTION.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    const long = "слово ".repeat(60).trim();
    const cut = snippet(long);
    expect(cut.length).toBeLessThanOrEqual(DESCRIPTION_MAX);
    expect(cut.endsWith("слово…")).toBe(true);
    expect(snippet("коротко")).toBe("коротко");
  });

  it("describes the home page as its shell does", () => {
    expect(shell).toContain(`<meta name="description" content="${SITE_DESCRIPTION}" />`);
  });
});
