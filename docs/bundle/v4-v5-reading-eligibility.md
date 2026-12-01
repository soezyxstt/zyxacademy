# Check an exact V4-to-V5 reading candidate

The staging repository's archive eligibility helper takes two ZIPs and their
expected canonical checksums. It is an internal pure proof, not a route,
an approval, a progress rewrite, or a publication action. It always reports
`releaseAuthorized: false`, even for a structurally compatible pair.

- For a chapter, keep one exact Article ID, one exact Diktat ID, one canonical
  course and chapter, and the original section keys. The V4 Article must
  become a real V5 Article; the paired Diktat remains V4. The document edition
  numbers must advance. Cards, sets and their pins must remain unchanged.
- For an exam summary, keep the exact ordered chapter IDs and UTS or UAS
  designation across both documents and both editions. Exam summaries have no
  single chapter or card identities. Their access, publisher and reader tests
  remain separate from those for any single chapter.
- Both archive profiles use official admission. Source or Idea changes,
  stale pins, and a requirement to rebind a non-Diktat product fail closed.
  The two documents must individually have Idea and source-material pins
  matching their own declared IDs, versions and hashes. A source-chunk pin
  must name an explicitly scoped excerpt of one pinned source version; only a
  live provenance lookup can prove the chunk bytes and current hash.

This proof only accepts a *paired source archive*. Of the 19 newer targets,
13 are chapters and six are exam summaries, but at least the two Fisika
summaries have Article-only origins and independently published Diktat roots.
Those are explicitly ineligible here, so this shape can cover at most 17 of
19. Freeze each independent predecessor, receipt and scope separately; never
stitch their archives into a fabricated shared root.
A separate staging rollout must verify current canonical DB version, root and
access, published dependents, version floors, prior progress and historic
links, signed verification/render receipts and the release transaction.
The existing migration quarantine, tools, readers and publish codes are not
changed by this proof.
