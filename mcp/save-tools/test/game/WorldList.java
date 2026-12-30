import java.nio.file.Path;
import net.minecraft.SharedConstants;
import net.minecraft.server.Bootstrap;
import net.minecraft.world.level.storage.LevelStorageSource;

/**
 * Prints what the game's list of worlds shows of one: its name and its difficulty. A server that runs a world takes the
 * difficulty from its own settings; this is the reading a game with a window starts from.
 */
public class WorldList
{
    public static void main(String[] args) throws Exception
    {
        SharedConstants.tryDetectVersion();
        Bootstrap.bootStrap();
        Path world = Path.of(args[0]);
        try (var access = LevelStorageSource.createDefault(world.getParent()).createAccess(world.getFileName().toString()))
        {
            var settings = access.fixAndGetSummary().getSettings();
            System.out.println("LIST " + settings.levelName() + " | " + settings.difficultySettings().difficulty().getSerializedName());
        }
    }
}
