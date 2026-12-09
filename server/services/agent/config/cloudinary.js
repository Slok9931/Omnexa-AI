import { v2 as cloudinary } from 'cloudinary';

let uploadHandler;

/** Test seam: replace the real upload (e.g. to capture the generated file). Pass null to restore. */
export const setUploadHandler = (handler) => {
  uploadHandler = handler ?? undefined;
};

// Configured on first use, so dotenv has already loaded.
export const uploadBuffer = (buffer, { resourceType, extension }) => {
  if (uploadHandler) return Promise.resolve(uploadHandler(buffer, { resourceType, extension }));
  const {
    CLOUDINARY_CLOUD_NAME: cloud_name,
    CLOUDINARY_API_KEY: api_key,
    CLOUDINARY_API_SECRET: api_secret,
  } = process.env;
  if (!cloud_name || !api_key || !api_secret) throw new Error('Cloudinary is not configured');
  cloudinary.config({ cloud_name, api_key, api_secret, secure: true });

  const id = crypto.randomUUID();
  // Raw files need the extension in the public id; images get it added by Cloudinary.
  const publicId = resourceType === 'raw' ? `${id}.${extension}` : id;

  return new Promise((resolve, reject) => {
    cloudinary.uploader
      .upload_stream(
        { folder: 'omnexa', public_id: publicId, resource_type: resourceType },
        (error, result) => (error ? reject(new Error(error.message)) : resolve(result.secure_url)),
      )
      .end(buffer);
  });
};
