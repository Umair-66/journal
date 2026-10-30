import Link from 'next/link';

export const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export function PageHead({ eyebrow, title, lead }: { eyebrow?: string; title: string; lead?: React.ReactNode }) {
  return (
    <section className="pagehead"><div className="wrap">
      {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
      <h1>{title}</h1>
      {lead ? <p className="lead">{lead}</p> : null}
    </div></section>
  );
}

export function SubmitRail() {
  return (
    <div className="box"><h4>Ready to submit?</h4>
      <p style={{ fontSize: '.9rem', marginBottom: 12 }} className="muted">Check the submission guidelines and checklist first.</p>
      <Link className="btn btn-p btn-s" href="/submit">Start a submission</Link>
    </div>
  );
}

export function Policy({ eyebrow, title, lead, sections, rail }: { eyebrow: string; title: string; lead?: string; sections: [string, React.ReactNode][]; rail?: React.ReactNode }) {
  return (
    <>
      <PageHead eyebrow={eyebrow} title={title} lead={lead} />
      <div className="wrap layout">
        <article className="panel prose" style={{ maxWidth: 'none' }}>
          {sections.map(([h, body]) => (
            <section key={h} style={{ display: 'grid', gap: 14 }}>
              <h2 id={slug(h)}>{h}</h2>
              {body}
            </section>
          ))}
        </article>
        <aside className="rail">
          <div className="box"><h4>On this page</h4><nav>{sections.map(([h]) => <a key={h} href={'#' + slug(h)}>{h}</a>)}</nav></div>
          {rail ?? <SubmitRail />}
        </aside>
      </div>
    </>
  );
}

export const UL = ({ items }: { items: React.ReactNode[] }) => <ul>{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;
export const OL = ({ items }: { items: React.ReactNode[] }) => <ol>{items.map((x, i) => <li key={i}>{x}</li>)}</ol>;
