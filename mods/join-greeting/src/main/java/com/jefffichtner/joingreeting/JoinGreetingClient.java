package com.jefffichtner.joingreeting;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.networking.v1.ClientPlayConnectionEvents;
import net.minecraft.network.chat.Component;

public class JoinGreetingClient implements ClientModInitializer
{
	public static final String GREETING = "Hello from Join Greeting!";

	@Override
	public void onInitializeClient()
	{
		ClientPlayConnectionEvents.JOIN.register((handler, sender, client) ->
			client.execute(() -> client.player.sendSystemMessage(Component.literal(GREETING))));
	}
}
