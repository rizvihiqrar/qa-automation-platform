# A stack written in a hurry. The plan it gives breaks seven of the eight rules on purpose.
terraform {
  required_providers {
    local = { source = "hashicorp/local" }
  }
}

variable "output_dir" {
  type    = string
  default = "./out"
}

variable "db_password" {
  type    = string
  default = "hunter2"
}

variable "environments" {
  type    = map(number)
  default = { dev = 8080, test = 8081, qa = 8082, staging = 8083, prod = 8084 }
}

resource "local_file" "compose" {
  for_each        = var.environments
  filename        = "${var.output_dir}/${each.key}/docker-compose.yml"
  file_permission = "0777"
  content = yamlencode({
    services = {
      "desk-queue" = {
        image = "desk-queue:latest"
        ports = ["0.0.0.0:${each.value}:8080"]
      }
    }
  })
}

resource "local_file" "secrets" {
  for_each        = var.environments
  filename        = "${var.output_dir}/${each.key}/secrets.env"
  file_permission = "0777"
  content         = "DB_PASSWORD=${var.db_password}\n"
}

resource "local_file" "notes" {
  for_each        = toset(["dev"])
  filename        = "${var.output_dir}/dev/notes.txt"
  file_permission = "0644"
  content         = "only dev has notes\n"
}
