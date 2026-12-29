resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = aws_subnet.database[*].id
}

resource "aws_db_parameter_group" "main" {
  name   = local.name
  family = "postgres18"

  # The default since Postgres 15. Written down so that it can't change unnoticed.
  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
}

# A snapshot name can be used once. The random part lets production be destroyed a second time.
resource "random_id" "final_snapshot" {
  byte_length = 4
}

resource "aws_db_instance" "main" {
  identifier = local.name

  engine         = "postgres"
  engine_version = "18" # minor versions are installed automatically
  instance_class = "db.t4g.micro"

  storage_type      = "gp3"
  allocated_storage = 20
  storage_encrypted = true

  db_name  = "app"
  username = "app"
  # Sent to RDS but not kept in the state. See secrets.tf.
  password_wo         = ephemeral.random_password.database.result
  password_wo_version = var.secrets_version

  db_subnet_group_name   = aws_db_subnet_group.main.name
  vpc_security_group_ids = [aws_security_group.database.id]
  parameter_group_name   = aws_db_parameter_group.main.name
  publicly_accessible    = false
  multi_az               = false

  # Changes happen during the apply, not in the next maintenance window. Some restart the database.
  apply_immediately = true

  # These follow the environment and not deletion_protection. That one is switched off to destroy
  # production, which is exactly when the last snapshot matters.
  deletion_protection       = var.deletion_protection
  backup_retention_period   = local.is_dev ? 0 : 7
  delete_automated_backups  = local.is_dev
  skip_final_snapshot       = local.is_dev
  final_snapshot_identifier = local.is_dev ? null : "${local.name}-final-${random_id.final_snapshot.hex}"
}
