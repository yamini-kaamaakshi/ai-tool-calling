#!/bin/bash

# Upload files to Cloudflare R2
# Usage: ./upload-to-r2.sh <local-file-path>

if [ -z "$1" ]; then
  echo "Usage: ./upload-to-r2.sh <file-path>"
  echo "Example: ./upload-to-r2.sh documents/vacation-policy.pdf"
  exit 1
fi

FILE_PATH="$1"
FILE_NAME=$(basename "$FILE_PATH")

echo "Uploading $FILE_NAME to R2..."
wrangler r2 object put knowledge-base/"$FILE_NAME" --file="$FILE_PATH" --remote

echo "✅ Upload complete!"
echo "File available at: knowledge-base/$FILE_NAME"