package com.jefffichtner.orexray;

import java.util.ArrayList;
import java.util.List;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import com.mojang.blaze3d.platform.InputConstants;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.keymapping.v1.KeyMappingHelper;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.fabricmc.fabric.api.client.rendering.v1.level.LevelRenderEvents;
import net.minecraft.client.KeyMapping;
import net.minecraft.client.Minecraft;
import net.minecraft.core.BlockPos;
import net.minecraft.gizmos.GizmoStyle;
import net.minecraft.gizmos.Gizmos;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.world.level.ChunkPos;

public class OreXrayClient implements ClientModInitializer
{
	public static final String MOD_ID = "ore-xray";
	private static final Logger LOG = LoggerFactory.getLogger(MOD_ID);

	/** Chunks in each direction from the player's chunk: 4 chunks is 64 blocks. */
	private static final int RADIUS_CHUNKS = 4;
	private static final int CHUNKS_PER_TICK = 6;
	/** Upper bound on outlines drawn per frame, so a coal-heavy area cannot stall rendering. */
	private static final int MAX_OUTLINES = 4000;
	private static final float LINE_WIDTH = 2.0f;
	/** How often, in ticks, the list of outlines to draw is re-sorted around the player. */
	private static final int REBUILD_TICKS = 5;

	private final OreTracker tracker = new OreTracker(RADIUS_CHUNKS, CHUNKS_PER_TICK);
	private List<OreTracker.Hit> drawList = List.of();
	private KeyMapping toggleKey;
	private boolean enabled;
	private int ticksSinceToggle;

	@Override
	public void onInitializeClient()
	{
		KeyMapping.Category category = KeyMapping.Category.register(Identifier.fromNamespaceAndPath(MOD_ID, "main"));
		toggleKey = KeyMappingHelper.registerKeyMapping(
			new KeyMapping("key.ore-xray.toggle", InputConstants.Type.KEYBOARD, InputConstants.KEY_BACKSLASH, category));

		ClientTickEvents.END_CLIENT_TICK.register(this::onTick);
		LevelRenderEvents.BEFORE_GIZMOS.register(context -> drawOutlines(context.levelRenderer()));
		ClientPlayConnectionEvents.DISCONNECT.register((handler, client) ->
		{
			tracker.clear();
			drawList = List.of();
		});
	}

	private void onTick(Minecraft client)
	{
		while (toggleKey.consumeClick())
		{
			enabled = !enabled;
			ticksSinceToggle = 0;
			tracker.clear();
			drawList = List.of();
			LOG.info("Ore outlines {}", enabled ? "on" : "off");
			if (client.player != null)
			{
				client.player.sendOverlayMessage(Component.literal("Ore outlines " + (enabled ? "on" : "off")));
			}
		}

		if (!enabled || client.level == null || client.player == null)
		{
			return;
		}

		ChunkPos chunk = client.player.chunkPosition();
		tracker.tick(client.level, chunk.x(), chunk.z());

		ticksSinceToggle++;
		if (ticksSinceToggle % REBUILD_TICKS == 1)
		{
			BlockPos me = client.player.blockPosition();
			List<OreTracker.Hit> all = new ArrayList<>();
			tracker.hitsByChunk().forEach(all::addAll);
			drawList = DrawOrder.pick(all, OreTracker.Hit::priority, h -> (long) h.pos().distSqr(me), MAX_OUTLINES);
		}
		if (ticksSinceToggle == 40)
		{
			long rarest = drawList.stream().filter(h -> h.priority() == 0).count();
			LOG.info("Tracking {} ores in {} chunks, drawing {} ({} diamond or ancient debris)",
				tracker.hitCount(), tracker.chunkCount(), drawList.size(), rarest);
		}
	}

	private void drawOutlines(net.minecraft.client.renderer.LevelRenderer levelRenderer)
	{
		if (!enabled)
		{
			return;
		}
		try (Gizmos.TemporaryCollection ignored = levelRenderer.collectPerFrameRenderThreadGizmos())
		{
			for (OreTracker.Hit hit : drawList)
			{
				Gizmos.cuboid(hit.pos(), GizmoStyle.stroke(hit.color(), LINE_WIDTH)).setAlwaysOnTop();
			}
		}
	}
}
