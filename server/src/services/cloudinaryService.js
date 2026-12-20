// server/src/services/cloudinaryService.js
// Cloudinary upload and delete operations

const { cloudinary } = require('../config/cloudinary');

const uploadFile = async (filePath, folder = 'vibely/messages', resourceType = 'auto') => {
    const result = await cloudinary.uploader.upload(filePath, {
        folder, resource_type: resourceType, type: 'authenticated',
        use_filename: false, unique_filename: true,
    });
    return {
        url: result.secure_url, publicId: result.public_id, resourceType: result.resource_type,
        format: result.format || '', bytes: result.bytes,
    };
};

// Only return a provider grant after the caller has established viewer access.
// Older uploads retain their legacy URLs until a separate storage migration.
function mediaGrant(item, seconds = 3600) {
    if (!item.protectedMedia) return item.fileUrl || item.mediaUrl || '';
    const expiry = Math.floor(Date.now() / 1000) + seconds;
    return cloudinary.utils.private_download_url(item.publicId, item.mediaFormat || undefined, {
        type: 'authenticated', resource_type: item.mediaResourceType,
        expires_at: item.expiresAt ? Math.min(expiry, Math.floor(new Date(item.expiresAt).getTime() / 1000)) : expiry,
        attachment: false, secure: true,
    });
}

const uploadAvatar = async (filePath, { profile = false } = {}) => {
    try {
        const result = await cloudinary.uploader.upload(filePath, {
            folder: 'vibely/avatars',
            resource_type: 'image',
            transformation: [
                profile ? { width: 512, height: 512, crop: 'limit' }
                    : { width: 300, height: 300, crop: 'fill', gravity: 'face' },
                { quality: 'auto', fetch_format: 'auto' },
            ],
        });

        return {
            url: result.secure_url,
            publicId: result.public_id,
        };
    } catch (error) {
        console.error('Cloudinary avatar upload error:', error.message);
        throw new Error('Failed to upload avatar');
    }
};

const deleteImage = async (publicId, resourceType = 'image', protectedMedia = false) => {
    try {
        await cloudinary.uploader.destroy(publicId, { resource_type: resourceType, type: protectedMedia ? 'authenticated' : 'upload' });
    } catch (error) {
        console.error('Cloudinary delete error:', error.message);
    }
};

module.exports = { uploadFile, uploadAvatar, deleteImage, mediaGrant };
