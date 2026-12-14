# Bulk-upload ROAR COUTURE product images

The uploader sends a whole local folder of product photographs to the existing Supabase Storage bucket `product-images`. It does not create products or variants.

## 1. Prepare local credentials

In the project root, create a file named `.env.local` (this filename is ignored by Git):

```dotenv
SUPABASE_URL=https://krifkhssrzgnyfnesxqw.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your_secret_key_from_supabase
```

Get the server-side secret from the Supabase project's API keys page. Use the secret/service-role key only in this local file. Never commit it, put it in a `VITE_` variable, or paste it into chat.

## 2. Install dependencies

Run `npm install` from the project root.

## 3. Test the folder first

Windows PowerShell:

```powershell
npm run upload:product-images -- "C:\Users\YourName\Pictures\ROAR Catalogue" --dry-run
```

macOS/Linux:

```bash
npm run upload:product-images -- "/path/to/ROAR Catalogue" --dry-run
```

The dry run lists supported images and skips empty files or files larger than 5 MB. Supported formats: JPG, JPEG, PNG, WebP and AVIF.

## 4. Upload

Run the same command without `--dry-run`. The uploader keeps subfolders under `catalogue/`, uploads three files at a time, and does not overwrite existing objects. Duplicate filenames are reported as failed rather than silently replacing an image.

## 5. Match images to products

A `product-image-uploads.csv` file is created in the project root. It lists each original relative filename, Supabase storage path, public URL and upload status. Keep this CSV with the product catalogue so each image can be matched to the correct genuine product.

**Important:** Uploading photos stores the image files only. Product names, prices, sizes and stock are entered separately after the catalogue is supplied.
