/**
 * XMP パケットを組み立てる —— Phase 3 の L4′.3。
 *
 * `xmp.ts`（pdf-lib の文書に XMP を書き込むもの）から、**文字列を作る部分だけ**を
 * 取り出した。書き込みは `xmp-cos.ts` が COS の上で行う。
 *
 * §14.3.2: XMP は XML のパケットで、`/Metadata` ストリームの中身になる。
 * 文字列の組み立てに PDF のオブジェクトモデルは要らない。
 */

import { outputDate, PACKAGE_INFO } from '../config.js';

export interface XmpOptions {
  title?: string;
  author?: string;
  /** dc:description（Info の Subject に対応） */
  subject?: string;
  /** pdf:Keywords（Info の Keywords に対応。空白区切りの 1 文字列） */
  keywords?: string;
  /**
   * pdf:Producer（Info の Producer に対応。Table 349 NOTE 6）。
   *
   * PDF 2.0 出力（B-16）では Info /Producer が非推奨になるため、**この経路が
   * 「PDF を書いた道具」の唯一の記録場所になる**。1.7 出力では Info 側が持つので省略される。
   */
  producer?: string;
  /** PDF/UA 宣言を含める場合の part（1 | 2） */
  pdfuaPart?: number;
  /**
   * `pdfuaid:rev` — PDF/UA-2 の版の年（ISO 14289-2 §5 Table 1。Required。値は `2024`）。
   * PDF/UA-1 は rev を持たない（ISO 14289-1 §5）ので、part 1 では渡さない。
   */
  pdfuaRev?: number;
  /**
   * PDF/A 宣言を含める場合の part（B-8 では 3）。
   * `pdfaConformance` と対で使う（PDF/A-1〜3 は conformance level を持つ）。
   */
  pdfaPart?: number;
  /**
   * PDF/A の conformance level（`'A'` | `'B'` | `'U'`）。B-8 のターゲットは `'B'`。
   * **PDF/A-4 は conformance level を持たない**ので、-4 では**渡さない**（B-20）。
   */
  pdfaConformance?: string;
  /**
   * `pdfaid:rev` — PDF/A-4 が conformance level の代わりに使う版の年（例 `2020`）。
   * -1〜-3 では使わない。
   */
  pdfaRev?: number;
  /**
   * `pdfaid:amd` — PDF/A の追補の識別（例 `2005`）。書き手は名乗らないが、
   * 入力が持っていたときに運ぶ（SPEC-WRITER-ENSURE-TAGGED-005）。
   */
  pdfaAmd?: string;
  /** dc:language */
  lang?: string;
  /**
   * W3C TDM Reservation Protocol（TDMRep）— `tdm:reservation`（shuji-bonji/pdf-writer-mcp#4）。
   * Final Community Group Report 2024-05-10 §6.6（PDF）: 1 = text and data mining の権利を留保、
   * 0 = 留保しない。名前空間は §6.6 の綴り `http://www.w3.org/ns/tdmrep/`（§6.5 EPUB 節の
   * `…tdmrep#` ではない）。**既定では書かない** — 書き手が明示したときだけ載せる。
   */
  tdmReservation?: 0 | 1;
  /** `tdm:policy` — TDM ポリシーの URL（§5.2）。`tdmReservation` と対で使う。 */
  tdmPolicy?: string;
  /**
   * xmp:CreateDate（ISO 8601）。更新時に元の作成日時を保持するために使う。省略時は現在時刻。
   *
   * **既存 PDF を読む経路では省略しないこと**（W-6）: `declarePdfa` / `ensure_tagged` は
   * `infoCreationDateIso()` で Info /CreationDate から補い、`syncXmpWithInfo` は
   * 既存 XMP → Info の順で解決する。**新規作成経路（`applyPdfuaCatalog`）は省略が正しい** —
   * そこで Info を読むと pdf-lib が `create()` 時に自動で入れた実時刻を拾ってしまい、
   * W-5 の documentDate（SOURCE_DATE_EPOCH の決定論を含む）を壊す。
   */
  createDate?: string;
  /**
   * この文書に焼き込む「現在時刻」（W-5）。Info 辞書側と**同一の `Date` を渡すこと**。
   * 省略時は `outputDate()` を独自に呼ぶが、その場合 Info 側と秒境界を跨ぐと
   * R-14.3.4-2/-5 の「fully equivalent」を破りうる。`setXmpMetadata` /
   * `syncXmpWithInfo` は `documentDate(doc)` を渡すので通常は意識しなくてよい。
   */
  now?: Date;
  /**
   * `dc:language` を書かない（既存の値をそのまま運ぶとき。SPEC-WRITER-OUTPUT-VERSION-003）。
   * `lang` は `dc:title` の `xml:lang` にだけ使う
   */
  omitLanguage?: boolean;
  /**
   * `xmp:CreatorTool`（Info の `/Creator` に対応。Table 349 NOTE 5）。
   * 省略時はこのサーバの名前。`null` は書かない（既存の値をそのまま運ぶとき）
   */
  creatorTool?: string | null;
  /** `xmp:MetadataDate` を `now` で書く（既存の XMP が持っていたとき） */
  metadataDate?: boolean;
  /** 既存の XMP から運ぶ `rdf:Description`（`xmp-carry.ts` の `descriptionOf` で作ったもの） */
  extraDescriptions?: readonly string[];
}

/**
 * W-6: Info /CreationDate を xmp:CreateDate 用の ISO 8601 に変換する。
 *
 * XMP を新設・再構築するとき、作成日時の引き継ぎ元が既存 XMP に無くても
 * **Info 辞書には残っている**ことがある（`ensure_pdfa` を既存 PDF に掛ける経路が典型）。
 * ここを見ずに現在時刻へフォールバックすると、Info /CreationDate ≠ xmp:CreateDate の
 * 不等価な文書を自分で作ることになり、R-14.3.4-4「両者が fully equivalent である限り
 * 他方へ追記してよい」の条件に反する（§14.3.4。発見経緯 = 制約テーブル PoC CT-META-4）。
 *
 * 変換は pdf-lib の `getCreationDate()`（タイムゾーン換算・§7.9.4 の既定値規則を実装済み）に
 * 委譲し、UTC の ISO 8601 で返す。等価性は「同一時点」であり表記の一致ではない。
 * 不正な日付文字列は undefined（壊れた値を XMP へ複製しない — その場合は now に落ちる）。
 */

/** XML の特殊文字をエスケープする（タイトル等に < & " が入りうる） */
export function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * PDF/UA Identification 拡張スキーマ記述（ISO 14289-1 §5 / veraPDF 5-1）。
 * pdfuaid 名前空間は XMP 標準スキーマではないので、使うなら pdfaExtension で
 * 「どんなプロパティを持つスキーマか」を自己記述する必要がある。
 */
const PDFUA_EXTENSION_SCHEMA_HEAD = `    <rdf:Description rdf:about=""
      xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/"
      xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#"
      xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
      <pdfaExtension:schemas>
        <rdf:Bag>
          <rdf:li rdf:parseType="Resource">
            <pdfaSchema:schema>PDF/UA Universal Accessibility Schema</pdfaSchema:schema>
            <pdfaSchema:namespaceURI>http://www.aiim.org/pdfua/ns/id/</pdfaSchema:namespaceURI>
            <pdfaSchema:prefix>pdfuaid</pdfaSchema:prefix>
            <pdfaSchema:property>
              <rdf:Seq>
                <rdf:li rdf:parseType="Resource">
                  <pdfaProperty:name>part</pdfaProperty:name>
                  <pdfaProperty:valueType>Integer</pdfaProperty:valueType>
                  <pdfaProperty:category>internal</pdfaProperty:category>
                  <pdfaProperty:description>Indicates, which part of ISO 14289 standard is followed</pdfaProperty:description>
                </rdf:li>`;

/** `pdfuaid:rev` の記述。PDF/UA-2 の宣言（rev を持つ）のときだけ足す */
const PDFUA_EXTENSION_SCHEMA_REV = `
                <rdf:li rdf:parseType="Resource">
                  <pdfaProperty:name>rev</pdfaProperty:name>
                  <pdfaProperty:valueType>Integer</pdfaProperty:valueType>
                  <pdfaProperty:category>internal</pdfaProperty:category>
                  <pdfaProperty:description>Indicates the year of the ISO 14289 part that is followed</pdfaProperty:description>
                </rdf:li>`;

const PDFUA_EXTENSION_SCHEMA_TAIL = `
              </rdf:Seq>
            </pdfaSchema:property>
          </rdf:li>
        </rdf:Bag>
      </pdfaExtension:schemas>
    </rdf:Description>`;

/**
 * TDMRep の拡張スキーマ記述（#4）。
 *
 * `tdm` 名前空間は ISO 19005 の定義済みスキーマに無いので、PDF/A を宣言する文書では
 * pdfuaid と同じく `pdfaExtension` で自己記述しないと、veraPDF が ISO 19005-2/-3 6.6.2.3.1
 * （19005-1 は 6.7.8）で落とす。実測（veraPDF 1.28.2・2026-10-12）: 記述無しは test1・test2 が
 * `tdm:reservation` / `tdm:policy` で FAIL、この記述を足すと XMP の違反は出ない。
 * W3C Report §6.6 の注記「PDF/A validator will raise errors」はこの記述が無いときの話である。
 */
const TDM_EXTENSION_SCHEMA = `    <rdf:Description rdf:about=""
      xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/"
      xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#"
      xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#">
      <pdfaExtension:schemas>
        <rdf:Bag>
          <rdf:li rdf:parseType="Resource">
            <pdfaSchema:schema>TDM Reservation Protocol Schema</pdfaSchema:schema>
            <pdfaSchema:namespaceURI>http://www.w3.org/ns/tdmrep/</pdfaSchema:namespaceURI>
            <pdfaSchema:prefix>tdm</pdfaSchema:prefix>
            <pdfaSchema:property>
              <rdf:Seq>
                <rdf:li rdf:parseType="Resource">
                  <pdfaProperty:name>reservation</pdfaProperty:name>
                  <pdfaProperty:valueType>Integer</pdfaProperty:valueType>
                  <pdfaProperty:category>external</pdfaProperty:category>
                  <pdfaProperty:description>1 if text and data mining rights are reserved, 0 if they are not (W3C TDMRep)</pdfaProperty:description>
                </rdf:li>
                <rdf:li rdf:parseType="Resource">
                  <pdfaProperty:name>policy</pdfaProperty:name>
                  <pdfaProperty:valueType>URL</pdfaProperty:valueType>
                  <pdfaProperty:category>external</pdfaProperty:category>
                  <pdfaProperty:description>URL of the TDM policy that applies to this document (W3C TDMRep)</pdfaProperty:description>
                </rdf:li>
              </rdf:Seq>
            </pdfaSchema:property>
          </rdf:li>
        </rdf:Bag>
      </pdfaExtension:schemas>
    </rdf:Description>`;

export function buildXmpPacket(opts: XmpOptions): string {
  // W-5: 呼び出し側が渡した Date（= Info 辞書に書くのと同じ瞬間）を使う。
  // SOURCE_DATE_EPOCH（E-6）設定時はどちらの経路でも同じ固定時刻になる
  const now = (opts.now ?? outputDate()).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const parts: string[] = [];

  // B-8: PDF/A Identification（veraPDF `6.6.4-1`「The PDF/A version and conformance level of a
  // file shall be specified using the PDF/A Identification extension schema」）。
  // pdfuaid と違って pdfaExtension での自己記述は要らない — pdfaid は PDF/A 自身が定義する
  // 既知のスキーマであり、拡張スキーマ記述が必要なのは「PDF/A から見て未知の名前空間」の側だから
  if (opts.pdfaPart !== undefined) {
    const conformance =
      opts.pdfaConformance !== undefined
        ? `      <pdfaid:conformance>${escapeXml(opts.pdfaConformance)}</pdfaid:conformance>\n`
        : '';
    // PDF/A-4 は conformance level を持たず、代わりに rev（版の年）を名乗る
    const rev =
      opts.pdfaRev !== undefined ? `      <pdfaid:rev>${opts.pdfaRev}</pdfaid:rev>\n` : '';
    const amd =
      opts.pdfaAmd !== undefined
        ? `      <pdfaid:amd>${escapeXml(opts.pdfaAmd)}</pdfaid:amd>\n`
        : '';
    parts.push(
      `    <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">\n` +
        `      <pdfaid:part>${opts.pdfaPart}</pdfaid:part>\n` +
        conformance +
        rev +
        amd +
        `    </rdf:Description>`,
    );
  }

  if (opts.pdfuaPart !== undefined) {
    // ISO 14289-2 §5: PDF/UA-2 は part（2）と rev（2024）の両方を Required とする
    const rev =
      opts.pdfuaRev !== undefined ? `      <pdfuaid:rev>${opts.pdfuaRev}</pdfuaid:rev>\n` : '';
    parts.push(
      `    <rdf:Description rdf:about="" xmlns:pdfuaid="http://www.aiim.org/pdfua/ns/id/">\n` +
        `      <pdfuaid:part>${opts.pdfuaPart}</pdfuaid:part>\n` +
        rev +
        `    </rdf:Description>`,
    );
    // ISO 14289-1 5-1: pdfuaid は XMP の定義済みスキーマではないため、
    // PDF/A 拡張スキーマ記述（pdfaExtension）で宣言しないと準拠と認められない
    parts.push(
      PDFUA_EXTENSION_SCHEMA_HEAD +
        (opts.pdfuaRev !== undefined ? PDFUA_EXTENSION_SCHEMA_REV : '') +
        PDFUA_EXTENSION_SCHEMA_TAIL,
    );
  }

  // #4: TDMRep。reservation が無い policy は Report の形に無いので書かない。
  if (opts.tdmReservation !== undefined) {
    const policy =
      opts.tdmPolicy !== undefined
        ? `      <tdm:policy>${escapeXml(opts.tdmPolicy)}</tdm:policy>\n`
        : '';
    parts.push(
      `    <rdf:Description rdf:about="" xmlns:tdm="http://www.w3.org/ns/tdmrep/">\n` +
        `      <tdm:reservation>${opts.tdmReservation}</tdm:reservation>\n` +
        policy +
        `    </rdf:Description>`,
    );
    // PDF/A を宣言する文書でだけ拡張スキーマを同梱する。宣言しない文書に足しても害は無いが、
    // 要らないものを増やさない（受入条件: PDF/A 以外では書かない）
    if (opts.pdfaPart !== undefined) parts.push(TDM_EXTENSION_SCHEMA);
  }

  const dc: string[] = [];
  if (opts.title) {
    // xml:lang は必須ではないが、付けると読み上げ言語が確定する
    const langAttr = opts.lang ? ` xml:lang="${escapeXml(opts.lang)}"` : ' xml:lang="x-default"';
    dc.push(
      `      <dc:title>\n        <rdf:Alt>\n          <rdf:li${langAttr}>${escapeXml(opts.title)}</rdf:li>\n        </rdf:Alt>\n      </dc:title>`,
    );
  }
  if (opts.author) {
    dc.push(
      `      <dc:creator>\n        <rdf:Seq>\n          <rdf:li>${escapeXml(opts.author)}</rdf:li>\n        </rdf:Seq>\n      </dc:creator>`,
    );
  }
  if (opts.subject) {
    dc.push(
      `      <dc:description>\n        <rdf:Alt>\n          <rdf:li xml:lang="x-default">${escapeXml(opts.subject)}</rdf:li>\n        </rdf:Alt>\n      </dc:description>`,
    );
  }
  if (opts.lang && opts.omitLanguage !== true) {
    dc.push(
      `      <dc:language>\n        <rdf:Bag>\n          <rdf:li>${escapeXml(opts.lang)}</rdf:li>\n        </rdf:Bag>\n      </dc:language>`,
    );
  }
  if (dc.length > 0) {
    parts.push(
      `    <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">\n${dc.join('\n')}\n    </rdf:Description>`,
    );
  }

  // pdf: 名前空間は Keywords と Producer を共有する。片方だけでも出す
  const pdfNs: string[] = [];
  if (opts.keywords) {
    pdfNs.push(`      <pdf:Keywords>${escapeXml(opts.keywords)}</pdf:Keywords>`);
  }
  if (opts.producer) {
    pdfNs.push(`      <pdf:Producer>${escapeXml(opts.producer)}</pdf:Producer>`);
  }
  if (pdfNs.length > 0) {
    parts.push(
      `    <rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/">\n${pdfNs.join('\n')}\n    </rdf:Description>`,
    );
  }

  const creatorTool =
    opts.creatorTool === undefined
      ? `${PACKAGE_INFO.name}/${PACKAGE_INFO.version}`
      : opts.creatorTool;
  parts.push(
    `    <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">\n` +
      (creatorTool === null
        ? ''
        : `      <xmp:CreatorTool>${escapeXml(creatorTool)}</xmp:CreatorTool>\n`) +
      `      <xmp:CreateDate>${escapeXml(opts.createDate ?? now)}</xmp:CreateDate>\n` +
      `      <xmp:ModifyDate>${now}</xmp:ModifyDate>\n` +
      (opts.metadataDate === true ? `      <xmp:MetadataDate>${now}</xmp:MetadataDate>\n` : '') +
      `    </rdf:Description>`,
  );
  parts.push(...(opts.extraDescriptions ?? []));

  return `<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="${escapeXml(PACKAGE_INFO.name)}">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
${parts.join('\n')}
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;
}
