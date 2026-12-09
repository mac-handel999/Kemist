'use strict';

const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const store = require('../db');
const { cleanText, nrnKey } = require('../lib/helpers');
const { MAX_DRUG_IMAGE_SIZE, detectDrugImage } = require('../lib/drug-image');

const router = express.Router();
const BUCKET = 'drug-images';
const MAX_FILES = 5;
const MAX_TOTAL_UPLOAD_SIZE = 4 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REPORT_TYPES = ['suspected_fake', 'packaging_mismatch', 'adverse_reaction', 'quality_concern', 'incorrect_record', 'other'];
const submissionLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: 6,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many medicine reports from this connection. Please try again later.' },
});
const parseImages = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_DRUG_IMAGE_SIZE, files: MAX_FILES, fields: 20, fieldSize: 3000 },
}).array('images', MAX_FILES);

function parseDate(value, label) {
  const date = cleanText(value, 10);
  if (!date) return null;
  const parsed = new Date(`${date}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    const error = new Error(`Enter a valid ${label}.`);
    error.statusCode = 400;
    throw error;
  }
  return date;
}

function uploadError(error) {
  if (!(error instanceof multer.MulterError)) return null;
  const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
  const message = error.code === 'LIMIT_FILE_SIZE'
    ? `Each image must be no larger than ${MAX_DRUG_IMAGE_SIZE / (1024 * 1024)} MB.`
    : error.code === 'LIMIT_FILE_COUNT'
      ? `Upload no more than ${MAX_FILES} images.`
      : 'The uploaded files could not be processed.';
  return { status, message };
}

router.post('/', submissionLimiter, (req, res, next) => {
  parseImages(req, res, (error) => {
    if (!error) return next();
    const parsedError = uploadError(error);
    if (parsedError) return res.status(parsedError.status).json({ error: parsedError.message });
    next(error);
  });
}, async (req, res) => {
  const body = req.body || {};
  const files = req.files || [];
  if (body.website) return res.status(201).json({ message: 'Report received.' });

  const reportType = cleanText(body.report_type, 40);
  let expiryDate;
  let purchaseDate;
  try {
    expiryDate = parseDate(body.expiry_date, 'expiry date');
    purchaseDate = parseDate(body.purchase_date, 'purchase date');
  } catch (error) {
    return res.status(error.statusCode || 400).json({ error: error.message });
  }
  const report = {
    report_type: reportType,
    product_name: cleanText(body.product_name, 150),
    nrn: cleanText(body.nrn, 40) || null,
    batch_number: cleanText(body.batch_number, 50) || null,
    expiry_date: expiryDate,
    manufacturer: cleanText(body.manufacturer, 150) || null,
    where_bought: cleanText(body.where_bought, 200) || null,
    purchase_date: purchaseDate,
    details: cleanText(body.details, 2000),
    contact: cleanText(body.contact, 120) || null,
    images: [],
  };
  if (!REPORT_TYPES.includes(report.report_type)) {
    return res.status(400).json({ error: 'Choose a valid report type.' });
  }
  if (report.product_name.length < 2) {
    return res.status(400).json({ error: 'Enter the name of the medicine.' });
  }
  if (report.details.length < 10) {
    return res.status(400).json({ error: 'Tell us what you noticed (at least 10 characters).' });
  }
  if (files.length && body.image_consent !== 'yes') {
    return res.status(400).json({ error: 'Confirm that you have permission to share the selected pack photos.' });
  }
  if (files.length && store.mode !== 'supabase') {
    return res.status(503).json({ error: 'Image uploads require the Supabase storage service.' });
  }
  if (files.reduce((total, file) => total + file.size, 0) > MAX_TOTAL_UPLOAD_SIZE) {
    return res.status(413).json({ error: 'The combined image upload must be no larger than 4 MB.' });
  }

  const inspectedFiles = files.map((file) => ({ file, image: detectDrugImage(file.buffer) }));
  if (inspectedFiles.some(({ file, image }) => !image || image.mimeType !== file.mimetype)) {
    return res.status(400).json({ error: 'Only valid JPEG, PNG, or WebP images can be uploaded.' });
  }

  let drugId = cleanText(body.drug_id, 36) || null;
  if (drugId && !UUID.test(drugId)) return res.status(400).json({ error: 'Invalid medicine record.' });

  const uploadedPaths = [];
  let savedReport = null;
  let candidatesSaved = false;
  try {
    if (drugId) {
      const drug = await store.getDrug(drugId);
      if (!drug) return res.status(404).json({ error: 'Medicine record not found.' });
    } else if (report.nrn) {
      const matchingDrugs = await store.findByNrn(nrnKey(report.nrn));
      if (matchingDrugs.length === 1) drugId = matchingDrugs[0].id;
    }

    const candidateRows = [];
    for (const { file, image } of inspectedFiles) {
      const storagePath = `medicine-reports/${crypto.randomUUID()}.${image.extension}`;
      uploadedPaths.push(storagePath);
      const { error } = await store.client.storage.from(BUCKET).upload(storagePath, file.buffer, {
        contentType: image.mimeType,
        upsert: false,
      });
      if (error) {
        const uploadError = new Error(`Image upload failed: ${error.message}`);
        uploadError.statusCode = 502;
        throw uploadError;
      }

      const { data } = store.client.storage.from(BUCKET).getPublicUrl(storagePath);
      report.images.push(data.publicUrl);
      candidateRows.push({
        drug_id: drugId,
        nrn: report.nrn,
        search_query: report.product_name,
        image_url: data.publicUrl,
        thumbnail_url: data.publicUrl,
        source_domain: 'Community upload',
        file_size_bytes: file.size,
        mime_type: image.mimeType,
        status: 'pending',
        download_path: storagePath,
        search_metadata: { submission_type: 'community_pack_photo' },
      });
    }

    savedReport = await store.insertMedicineReport(report);
    if (candidateRows.length) {
      const { error } = await store.client.from('image_candidates').insert(candidateRows);
      if (error) throw new Error(`Image review queue failed: ${error.message}`);
      candidatesSaved = true;
    }

    res.status(201).json({
      message: 'Report received. Thank you.',
      id: savedReport.id,
      image_count: report.images.length,
      image_review: report.images.length ? 'pending' : null,
    });
  } catch (error) {
    const cleanupErrors = [];
    if (candidatesSaved && store.mode === 'supabase') {
      try {
        const { error: cleanupError } = await store.client
          .from('image_candidates')
          .delete()
          .eq('source_domain', 'Community upload')
          .in('download_path', uploadedPaths);
        if (cleanupError) cleanupErrors.push(cleanupError);
      } catch (cleanupError) {
        cleanupErrors.push(cleanupError);
      }
    }
    if (savedReport && store.mode === 'supabase') {
      try {
        const { error: cleanupError } = await store.client.from('medicine_reports').delete().eq('id', savedReport.id);
        if (cleanupError) cleanupErrors.push(cleanupError);
      } catch (cleanupError) {
        cleanupErrors.push(cleanupError);
      }
    }
    if (uploadedPaths.length && store.mode === 'supabase') {
      try {
        const { error: cleanupError } = await store.client.storage.from(BUCKET).remove(uploadedPaths);
        if (cleanupError) cleanupErrors.push(cleanupError);
      } catch (cleanupError) {
        cleanupErrors.push(cleanupError);
      }
    }
    console.error('Medicine report submission error:', error);
    if (cleanupErrors.length) console.error('Medicine report cleanup errors:', cleanupErrors);

    const status = Number.isInteger(error.statusCode) ? error.statusCode : 500;
    const message = cleanupErrors.length
      ? 'The report could not be saved and uploaded images need cleanup. Please contact support.'
      : status === 502
        ? 'An image could not be uploaded. Please try again.'
        : 'Failed to submit the medicine report. Please try again.';
    res.status(status).json({ error: message });
  }
});

router.use((error, _req, res, next) => {
  const parsedError = uploadError(error);
  if (parsedError) return res.status(parsedError.status).json({ error: parsedError.message });
  next(error);
});

module.exports = router;
