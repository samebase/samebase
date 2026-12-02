import { Component } from "@effect/ui";
import { Story } from "@effect/ui/testing";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { fleetStage } from "../dev/fixtures.ts";
import { assembleStagePayload, parseWithoutSecretValues, rowRecord } from "../src/sanitize.ts";
import { DiagramEvents, DiagramMessage, DiagramNoDeps, SaveBoxChanges } from "./Diagram.ts";

const stageOf = (rows: ReadonlyArray<{ fqn: string }>) =>
  assembleStagePayload({
    stack: "acme/fleet",
    stage: "prod",
    rows: rows.map((row) =>
      rowRecord({ fqn: row.fqn, state: parseWithoutSecretValues(JSON.stringify(row)) }),
    ),
    outputUrls: [],
    run: null,
  });

const payload = stageOf(fleetStage(2));

describe("Diagram", () => {
  it.effect("while live, an answer keeps the pan and zoom and flashes the boxes it changed", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(DiagramNoDeps, {
        stack: "acme/fleet",
        stage: "prod",
        selected: null,
        live: true,
        initialBoxChanges: {},
      });
      s.loaded("stage", payload).send(DiagramMessage.ResizedCanvas({ width: 400, height: 600 }));
      assert.deepStrictEqual(s.model.changed, []);
      s.send(DiagramMessage.ClickedZoomIn());
      const view = s.model.view;

      const rows = fleetStage(3).map((row) =>
        row.fqn === "Worker 01" ? { ...row, status: "updating" } : row,
      );
      s.loaded("stage", stageOf(rows));
      assert.deepStrictEqual(s.model.view, view);
      assert.deepStrictEqual(s.model.changed, ["Cache 02", "Worker 01", "Worker 02"]);
    }),
  );

  it.effect("pans and pinches with two fingers, and a tap on the canvas clears the selection", () =>
    Effect.gen(function* () {
      const s = yield* Story.make(DiagramNoDeps, {
        stack: "acme/fleet",
        stage: "prod",
        selected: "Worker 00",
        live: false,
        initialBoxChanges: {},
      });
      s.loaded("stage", payload).send(DiagramMessage.ResizedCanvas({ width: 400, height: 600 }));
      const fitted = s.model.view;
      assert.isAtMost(fitted.scale, 1);

      // The fingers move apart from 100 to 200 px: the view doubles about their centre, (150, 100),
      // and moves by the 50 px their centre moved.
      s.send(DiagramMessage.TouchedCanvas({ pointerId: 1, x: 100, y: 100, box: false }))
        .send(DiagramMessage.TouchedCanvas({ pointerId: 2, x: 200, y: 100, box: true }))
        .send(DiagramMessage.MovedTouch({ pointerId: 2, x: 300, y: 100 }));
      const scale = Math.min(2.5, fitted.scale * 2);
      const ratio = scale / fitted.scale;
      assert.deepStrictEqual(s.model.view, {
        scale,
        x: 150 - (150 - fitted.x) * ratio + 50,
        y: 100 - (100 - fitted.y) * ratio,
      });
      // Lifting the fingers after a pinch is no tap.
      s.send(DiagramMessage.LiftedTouch({ pointerId: 1, x: 100, y: 100 })).send(
        DiagramMessage.LiftedTouch({ pointerId: 2, x: 300, y: 100 }),
      );
      assert.deepStrictEqual(s.current.emitted, []);

      // A finger on a box is no tap on the canvas; one on the canvas that hardly moves is.
      s.send(DiagramMessage.TouchedCanvas({ pointerId: 3, x: 50, y: 50, box: true })).send(
        DiagramMessage.LiftedTouch({ pointerId: 3, x: 50, y: 50 }),
      );
      assert.deepStrictEqual(s.current.emitted, []);
      s.send(DiagramMessage.TouchedCanvas({ pointerId: 4, x: 50, y: 50, box: false }))
        .send(DiagramMessage.LiftedTouch({ pointerId: 4, x: 53, y: 52 }))
        .emitted(DiagramEvents.RequestedSelect({ box: null }));
    }),
  );

  it.effect("moves and resizes a box by its handles, saves that for the stack, and resets it", () =>
    Effect.gen(function* () {
      const other = { "acme/web": { "Worker 00": { dx: 5, dy: 5, width: null, height: null } } };
      const s = yield* Story.make(DiagramNoDeps, {
        stack: "acme/fleet",
        stage: "prod",
        selected: null,
        live: false,
        initialBoxChanges: other,
      });
      s.loaded("stage", payload).send(DiagramMessage.ResizedCanvas({ width: 400, height: 600 }));
      const fitted = s.model.view;
      s.send(DiagramMessage.ClickedZoomIn());
      const { scale } = s.model.view;

      // A drag of the move bar moves the box by the drag at the diagram's zoom, in whole pixels.
      s.send(
        DiagramMessage.PressedBoxHandle({
          box: "Worker 00",
          handle: "move",
          pointerId: 1,
          x: 100,
          y: 100,
        }),
      )
        .send(DiagramMessage.MovedBoxHandle({ x: 140, y: 80 }))
        .send(DiagramMessage.ReleasedBoxHandle())
        .expectExact(SaveBoxChanges);
      const moved = {
        dx: Math.round(40 / scale),
        dy: Math.round(-20 / scale),
        width: null,
        height: null,
      };
      const afterMove = { ...other, "acme/fleet": { "Worker 00": moved } };
      assert.deepStrictEqual(s.pending[0]?.command.args, { changes: afterMove });
      s.emitted(DiagramEvents.ChangedBoxes({ changes: afterMove })).resolve(
        SaveBoxChanges,
        Component.noop,
      );

      // A drag of the grip sizes the box, within 160 to 640 wide and 72 to 800 high.
      s.send(
        DiagramMessage.PressedBoxHandle({
          box: "Worker 00",
          handle: "resize",
          pointerId: 2,
          x: 0,
          y: 0,
        }),
      )
        .send(DiagramMessage.MovedBoxHandle({ x: 5000, y: -5000 }))
        .send(DiagramMessage.ReleasedBoxHandle())
        .expectExact(SaveBoxChanges);
      const afterResize = {
        ...other,
        "acme/fleet": { "Worker 00": { ...moved, width: 640, height: 72 } },
      };
      assert.deepStrictEqual(s.pending[0]?.command.args, { changes: afterResize });
      s.emitted(DiagramEvents.ChangedBoxes({ changes: afterResize })).resolve(
        SaveBoxChanges,
        Component.noop,
      );

      // Reset layout removes the stack's changes and fits the diagram again.
      s.send(DiagramMessage.ClickedResetLayout()).expectExact(SaveBoxChanges);
      assert.deepStrictEqual(s.pending[0]?.command.args, { changes: other });
      s.emitted(DiagramEvents.ChangedBoxes({ changes: other })).resolve(
        SaveBoxChanges,
        Component.noop,
      );
      assert.deepStrictEqual(s.model.view, fitted);
    }),
  );
});
