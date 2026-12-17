package ec.integrasign.auth.cuenta;

import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;

public interface EventoRepositorio extends JpaRepository<Evento, UUID> {}
