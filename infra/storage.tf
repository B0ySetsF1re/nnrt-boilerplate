# Uploaded files. Only the API reads and writes them; visitors download through the API.
resource "aws_s3_bucket" "uploads" {
  # Bucket names are shared by all AWS customers, so the account id makes this one unique.
  bucket = "${local.name}-uploads-${data.aws_caller_identity.current.account_id}"

  # Dev is destroyed together with its files. In production AWS refuses until the bucket is empty.
  force_destroy = local.is_dev
}

resource "aws_s3_bucket_public_access_block" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# With Amazon's own key. A key of our own costs $1 a month and would only add a second permission to
# manage: whoever may read the bucket would need the key as well.
#trivy:ignore:AWS-0132
resource "aws_s3_bucket_server_side_encryption_configuration" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_policy" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Sid       = "OnlyHttps"
      Effect    = "Deny"
      Principal = "*"
      Action    = "s3:*"
      Resource  = [aws_s3_bucket.uploads.arn, "${aws_s3_bucket.uploads.arn}/*"]
      Condition = { Bool = { "aws:SecureTransport" = "false" } }
    }]
  })

  # S3 refuses two changes to a bucket's access at the same moment.
  depends_on = [aws_s3_bucket_public_access_block.uploads]
}

resource "aws_s3_bucket_lifecycle_configuration" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  rule {
    id     = "interrupted-uploads"
    status = "Enabled"
    filter {}

    # Large files arrive in parts. The parts of an upload that never finished are invisible, but paid.
    abort_incomplete_multipart_upload {
      days_after_initiation = 1
    }
  }
}
