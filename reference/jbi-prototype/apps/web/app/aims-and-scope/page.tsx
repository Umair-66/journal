import Link from 'next/link';
import { PageHead, SubmitRail } from '@/components/Page';
import { Note } from '@/components/Brand';
import { AREAS } from '@/lib/constants';
export const metadata = { title: 'Aims and scope' };
export default function Page() {
  return <>
    <PageHead eyebrow="About this journal" title="Aims and scope" />
    <div className="wrap layout">
      <article className="panel prose" style={{ maxWidth: 'none', gap: 16 }}>
        <p>JBI aims to publish high-quality research that advances knowledge across the biological sciences and their practical applications. Its scope encompasses fundamental biological mechanisms, agricultural improvement, biotechnology, environmental processes, computational methods, and biomedical applications.</p>
        <p>For clarity, the journal’s scope is organised around three connected areas:</p>
        <ul>
          <li><strong>Agricultural and Environmental Biosciences</strong>, including crop science, plant biology, soil systems, environmental microbiology, and sustainability.</li>
          <li><strong>Molecular Biology, Genetics, and Biotechnology</strong>, including biochemistry, genomics, gene regulation, genetic engineering, and biological technologies.</li>
          <li><strong>Computational, Microbial, and Biomedical Sciences</strong>, including bioinformatics, AI in bioscience, microbiology, diagnostics, drug discovery, and public health surveillance.</li>
        </ul>
        <p>These areas are an organising framework, not separate journals. The subject areas below describe the journal’s coverage within and across them.</p>
        <h2 id="subject-areas" style={{ marginTop: 8 }}>Subject areas</h2>
        <div className="scope-areas">{AREAS.map(([t, items]) => <div key={t}><h3><Link href={`/articles?area=${encodeURIComponent(t)}`} style={{ color: 'inherit', textDecoration: 'none' }}>{t}</Link></h3><ul>{items.map((x) => <li key={x}>{x}</li>)}</ul></div>)}</div>
        <Note>Research outside these categories may be considered when it makes a clear and substantial contribution to the life sciences or their applications. All submissions must meet the journal’s standards for scientific quality, methodological rigour, research integrity, and ethical compliance.</Note>
      </article>
      <aside className="rail"><div className="box"><h4>About this journal</h4><nav><Link href="/about">About the journal</Link><Link href="/editorial-board">Editorial board</Link><Link href="/article-types">Article types</Link><Link href="/indexing">Indexing</Link></nav></div><SubmitRail /></aside>
    </div>
  </>;
}
