# CloudFront gives the site HTTPS without a domain of its own. Only Next's build files are cached.

locals {
  # Policies that AWS provides, with the same ids in every account:
  # https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-cache-policies.html
  # https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/using-managed-origin-request-policies.html
  caching_disabled  = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"
  caching_optimized = "658327ea-f89d-4fab-a63d-7e88639e58f6"
  # Passes on every header, cookie and query string, the sign-in token included.
  all_viewer = "216adef6-5c7f-47e4-b989-5492eafa07d3"
}

# No web application firewall: it starts at about $6 a month. The API has its own rate limit.
#trivy:ignore:AWS-0011
resource "aws_cloudfront_distribution" "main" {
  comment         = local.name
  enabled         = true
  is_ipv6_enabled = true
  # Served from North America and Europe only, the cheapest choice. It works everywhere, just slower
  # further away.
  price_class = "PriceClass_100"
  aliases     = local.custom_domain ? [var.domain_name] : []

  origin {
    origin_id   = "load-balancer"
    domain_name = aws_lb.main.dns_name

    custom_origin_config {
      http_port              = 80
      https_port             = 443
      origin_protocol_policy = local.custom_domain ? "https-only" : "http-only"
      origin_ssl_protocols   = ["TLSv1.2"]
      # In seconds, twice the default. Counts from the end of an upload, not from its start.
      origin_read_timeout = 60
    }

    # Replaces the header if a visitor sends one.
    custom_header {
      name  = "X-Origin-Verify"
      value = random_password.origin_verify.result
    }
  }

  default_cache_behavior {
    target_origin_id         = "load-balancer"
    viewer_protocol_policy   = "redirect-to-https"
    allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
    cached_methods           = ["GET", "HEAD"]
    cache_policy_id          = local.caching_disabled
    origin_request_policy_id = local.all_viewer
  }

  # Next puts a hash of the content in these names, so a cached copy is never out of date.
  ordered_cache_behavior {
    path_pattern           = "/_next/static/*"
    target_origin_id       = "load-balancer"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD"]
    cached_methods         = ["GET", "HEAD"]
    compress               = true
    cache_policy_id        = local.caching_optimized
    # Needed with a custom domain: CloudFront compares the load balancer's certificate with the Host
    # header, and without it with the load balancer's own name, which would fail.
    origin_request_policy_id = local.all_viewer
  }

  viewer_certificate {
    cloudfront_default_certificate = !local.custom_domain
    acm_certificate_arn            = var.cloudfront_certificate_arn
    ssl_support_method             = local.custom_domain ? "sni-only" : null
    minimum_protocol_version       = local.custom_domain ? "TLSv1.2_2021" : null
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }
}
