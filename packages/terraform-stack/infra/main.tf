# The Desk Queue practice stack as code. It builds no cloud resources: Terraform writes the files an environment
# would run from (a Compose file, a settings file, and a secrets file) into a folder, one set per environment.
terraform {
  required_version = ">= 1.9"
  required_providers {
    local  = { source = "hashicorp/local", version = "~> 2.5" }
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }
}

variable "output_dir" {
  description = "Where the environment folders are written."
  type        = string
  default     = "./out"
}

variable "image" {
  description = "The Desk Queue image, with a pinned tag."
  type        = string
  default     = "desk-queue:1.0.0"
  validation {
    condition     = !endswith(var.image, ":latest") && strcontains(var.image, ":")
    error_message = "Pin the image to a tag; latest and no tag are not allowed."
  }
}

variable "environments" {
  description = "One entry per environment: the local port and the memory limit."
  type        = map(object({ port = number, memory = string }))
  default = {
    dev     = { port = 18080, memory = "128m" }
    staging = { port = 18081, memory = "128m" }
  }
}

resource "random_password" "db" {
  for_each = var.environments
  length   = 24
  special  = false
}

resource "local_file" "compose" {
  for_each        = var.environments
  filename        = "${var.output_dir}/${each.key}/docker-compose.yml"
  file_permission = "0644"
  content = yamlencode({
    services = {
      "desk-queue" = {
        image     = var.image
        ports     = ["127.0.0.1:${each.value.port}:8080"]
        user      = "1000"
        read_only = true
        mem_limit = each.value.memory
        env_file  = ["./secrets.env"]
        healthcheck = {
          test     = ["CMD", "node", "-e", "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
          interval = "10s"
          retries  = 3
        }
      }
    }
  })
}

resource "local_file" "settings" {
  for_each        = var.environments
  filename        = "${var.output_dir}/${each.key}/settings.env"
  file_permission = "0644"
  content         = "PORT=8080\nENVIRONMENT=${each.key}\n"
}

resource "local_sensitive_file" "secrets" {
  for_each        = var.environments
  filename        = "${var.output_dir}/${each.key}/secrets.env"
  file_permission = "0600"
  content         = "DB_PASSWORD=${random_password.db[each.key].result}\n"
}

output "compose_files" {
  value = { for k, f in local_file.compose : k => f.filename }
}
