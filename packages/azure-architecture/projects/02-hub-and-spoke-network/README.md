# Hub-and-spoke network rule tests

**Status:** Planned, not built
**Ideas:** A524

## Where it lives

Not built yet. When it is, it will be a package in this repository.

## What it shows

A hub network that holds the shared firewall, two spoke networks for the app and the data, and the route that sends every spoke's internet traffic through the firewall.

## The drawing

Dashed grey boxes are drawn only: they are in the picture to show the whole design, and are not deployed or tested.

```mermaid
flowchart TB
  internet["Internet"]
  subgraph hub["Hub network"]
    fw["Azure Firewall"]:::drawn
    vpn["VPN Gateway"]:::drawn
  end
  subgraph spokeApp["Spoke: app"]
    appSubnet["snet-app"]
    appRoute["Route 0.0.0.0/0 to firewall"]
  end
  subgraph spokeData["Spoke: data"]
    dataSubnet["snet-data"]
    dataRoute["Route 0.0.0.0/0 to firewall"]
  end
  rules["Route and rule data (JSON)"]
  tests["Tests: forced route, no public IP"]
  appSubnet --> appRoute
  dataSubnet --> dataRoute
  appRoute --> fw
  dataRoute --> fw
  fw --> internet
  vpn -.-> hub
  rules --> tests
  tests -.-> appSubnet
  tests -.-> dataSubnet
  classDef drawn stroke-dasharray: 5 3,fill:#f1f5f9,stroke:#64748b,color:#334155
```

## What was tested

- Nothing yet. This project is a drawing and a plan.
- When it is built: route tables and security rules held as data, with tests that no spoke reaches the internet except through the firewall, no resource has a public IP address, and every spoke subnet has the forced route. Delete one route and the test names the subnet.

## What was not deployed on purpose

- Azure Firewall (drawn only: it bills by the hour)
- VPN Gateway (drawn only: it bills by the hour)
- The virtual networks and peerings: the rules are read from data, never created

[← All six projects](../../README.md)
