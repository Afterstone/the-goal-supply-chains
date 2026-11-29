# Software Supply Chain

The domain of modeling software delivery as a Theory of Constraints system, from simple linear chains to branching supply chains with shared constraints, fan-in assembly, and rework.

## Core Elements

**Supply Chain**:
A directed graph of Stages and links that Work Items traverse from intake to completion. Primarily acyclic, with optional backward Rework edges.
_Avoid_: Pipeline, workflow, board

**Stage**:
A processing step in a Supply Chain with a nominal capacity and statistical variance.
_Avoid_: Station, node, box, column

**Work Item**:
A single discrete unit of software work moving through a Supply Chain.
_Avoid_: Ticket, card, token, PR

**Queue**:
Unscheduled Work Items waiting to be processed by a Stage.
_Avoid_: Backlog, pile, uncontrolled buffer

**Constraint**:
The Stage whose effective capacity limits the overall Throughput of the Supply Chain.
_Avoid_: Bottleneck (except as an informal synonym in explanatory prose)

## Flow Control

**Buffer**:
An intentional, bounded protective reserve of Work Items kept ahead of the Constraint so upstream fluctuations never starve it. Distinct from an uncontrolled Queue.
_Avoid_: Queue, stockpile

**Drum-Buffer-Rope (DBR)**:
A pull-based flow control policy where the Constraint sets the pace (Drum), a protective Buffer guards it from starvation, and a signal (Rope) caps new Work Item intake to keep WIP bounded.
_Avoid_: Kanban (as a synonym for DBR)

## Multi-Branch & Quality Dynamics

**Shared Constraint**:
A Stage fed by multiple independent upstream branches whose Work Items compete for the Stage's capacity.
_Avoid_: Contention point, merge node

**Fan-In Assembly**:
A Stage where parallel child Work Items split from the same parent must all arrive before the combined Work Item can proceed.
_Avoid_: Join gate, sync barrier

**Rework**:
A quality failure that sends a Work Item backward to an earlier Stage for reprocessing, consuming capacity a second time.
_Avoid_: Defect drain, scrap

## System Metrics

**Throughput**:
The rate at which finished Work Items exit the Supply Chain per unit of time.
_Avoid_: Velocity, output

**WIP (Work in Progress)**:
The total number of Work Items currently inside the Supply Chain, either waiting in Queues/Buffers or being processed by Stages. Corresponds to Goldratt's Inventory.
_Avoid_: Inventory (in UI labels), in-flight count

**Lead Time**:
The elapsed time from when a Work Item enters the Supply Chain until it exits as finished work.
_Avoid_: Cycle time, turnaround time
