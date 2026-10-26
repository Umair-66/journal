#!/usr/bin/env sh
# Validates live OAI-PMH responses against the official XML Schemas
# (OAI-PMH 2.0, oai_dc, oai-identifier, simple Dublin Core) with xmllint in a
# throwaway Alpine container. Needs Docker and network access to
# openarchives.org and dublincore.org.
#
#   tools/oai-validate.sh http://localhost:4000/oai [identifier]
#
# Exits non-zero if any response fails to validate.
set -eu

BASE="${1:-http://localhost:4000/oai}"
IDENTIFIER="${2:-}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

fetch() { curl -fsS "$BASE?$2" -o "$WORK/$1.xml"; echo "fetched $1: $2"; }
fetch identify            "verb=Identify"
fetch formats             "verb=ListMetadataFormats"
fetch sets                "verb=ListSets"
fetch identifiers         "verb=ListIdentifiers&metadataPrefix=oai_dc"
fetch records             "verb=ListRecords&metadataPrefix=oai_dc"
fetch error-verb          "verb=Nonsense"
fetch error-format        "verb=ListRecords&metadataPrefix=nonsense"
fetch error-norecords     "verb=ListRecords&metadataPrefix=oai_dc&from=2999-01-01"
if [ -n "$IDENTIFIER" ]; then fetch record "verb=GetRecord&metadataPrefix=oai_dc&identifier=$IDENTIFIER"; fi

# The OAI-PMH schema's <metadata>, <description> and <setDescription> are
# strict wildcards: a wrapper schema imports every namespace that appears
# inside them so xmllint validates those parts too.
cat > "$WORK/all.xsd" <<'XSD'
<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:agriome:validation">
  <xs:import namespace="http://www.openarchives.org/OAI/2.0/" schemaLocation="OAI-PMH.xsd"/>
  <xs:import namespace="http://www.openarchives.org/OAI/2.0/oai_dc/" schemaLocation="oai_dc.xsd"/>
  <xs:import namespace="http://www.openarchives.org/OAI/2.0/oai-identifier" schemaLocation="oai-identifier.xsd"/>
</xs:schema>
XSD

# On Windows (Git Bash) Docker needs the Windows form of the path.
MOUNT="$WORK"
if command -v cygpath >/dev/null 2>&1; then MOUNT="$(cygpath -w "$WORK")"; fi

MSYS_NO_PATHCONV=1 docker run --rm -v "$MOUNT:/x" alpine:3.20 sh -c '
  set -e
  apk add -q --no-progress libxml2-utils curl >/dev/null
  cd /x
  for f in OAI-PMH.xsd oai_dc.xsd oai-identifier.xsd; do curl -fsSL "http://www.openarchives.org/OAI/2.0/$f" -o "$f"; done
  curl -fsSL http://dublincore.org/schemas/xmls/simpledc20021212.xsd -o simpledc20021212.xsd
  sed -i "s#http://dublincore.org/schemas/xmls/simpledc20021212.xsd#simpledc20021212.xsd#" oai_dc.xsd
  status=0
  for f in *.xml; do xmllint --noout --schema all.xsd "$f" || status=1; done
  exit $status
'
