import { citeApa, citeBibtex, citeRis, type CitationInput } from '@agriome/shared';

// "Cite this article" (Phase 1R): APA, BibTeX and a RIS file, server-rendered
// so they are in the page's HTML.
export function CiteThisArticle({ citation }: { citation: CitationInput }) {
  const ris = citeRis(citation);
  return (
    <section className="space-y-3" aria-labelledby="cite">
      <h2 id="cite" className="text-xl font-semibold">
        Cite this article
      </h2>
      <div className="space-y-1">
        <h3 className="font-sans text-sm font-semibold">APA</h3>
        <p className="max-w-3xl text-sm" data-testid="cite-apa">
          {citeApa(citation)}
        </p>
      </div>
      <details className="space-y-1">
        <summary className="font-sans text-sm font-semibold">BibTeX</summary>
        <pre className="overflow-x-auto rounded bg-sheet p-2 font-mono text-xs" data-testid="cite-bibtex">
          {citeBibtex(citation)}
        </pre>
      </details>
      <p className="font-sans text-sm">
        <a href={`data:application/x-research-info-systems;charset=utf-8,${encodeURIComponent(ris)}`} download={`${citation.doi?.split('/').pop() ?? 'article'}.ris`}>
          Download RIS (EndNote, Zotero, Mendeley)
        </a>
      </p>
    </section>
  );
}
